// Payment recording with idempotency.
//
// Silks applied (see receipt.json):
//   trust.idempotency R01      — a retry after a failure, timeout or restart never books twice.
//   trust.effect-uniqueness R01 — one idempotency key → at most one booked payment; every
//                                successful answer for that key carries the same paymentId and content.
//
// State per idempotency key, kept in `store` (survives restarts):
//   pending → append is in progress (or the process died during it)
//   booked  → ledger.append resolved; the payment exists exactly once
//   failed  → ledger.append threw; nothing booked, a retry may book (same paymentId)
//
// Assumptions this relies on (documented, not hidden):
//   1. `ledger.append` either books or throws: a throw means "not booked".
//   2. One app instance at a time per store. `store` has no compare-and-set, so two live
//      instances racing on the same key cannot be fully excluded; in one process,
//      concurrent calls are serialised per key.
//   3. A "pending" record found with no call in flight in this process means a crash
//      during append: we cannot know whether the ledger booked it, so we refuse with
//      code 'IN_DOUBT' instead of risking a second booking. Reconcile against the ledger.

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payments:idem:';
const CURRENCY_RE = /^[A-Z]{3}$/;
const MAX_KEY_LENGTH = 255;

function fail(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function isNonEmptyString(v, max = MAX_KEY_LENGTH) {
  return typeof v === 'string' && v.trim().length > 0 && v.length <= max;
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw fail('VALIDATION', 'request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (!isNonEmptyString(idempotencyKey)) {
    throw fail('VALIDATION', `idempotencyKey must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`);
  }
  if (!isNonEmptyString(orderId)) {
    throw fail('VALIDATION', `orderId must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`);
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be a safe integer greater than 0 (smallest currency unit)');
  }
  if (typeof currency !== 'string' || !CURRENCY_RE.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter uppercase ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function samePayload(saved, req) {
  return saved.orderId === req.orderId && saved.amount === req.amount && saved.currency === req.currency;
}

function result(saved, replayed) {
  return {
    paymentId: saved.paymentId,
    orderId: saved.orderId,
    amount: saved.amount,
    currency: saved.currency,
    replayed,
  };
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw fail('VALIDATION', 'store with get/set is required');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw fail('VALIDATION', 'ledger with append is required');
  }

  // Per-key serialisation inside this process: a concurrent duplicate waits for the
  // first call, then reads its outcome from the store.
  const locks = new Map();

  async function withKeyLock(key, fn) {
    const previous = locks.get(key) ?? Promise.resolve();
    let release;
    const current = new Promise((r) => { release = r; });
    const tail = previous.then(() => current);
    locks.set(key, tail);
    await previous;
    try {
      return await fn();
    } finally {
      release();
      if (locks.get(key) === tail) locks.delete(key);
    }
  }

  async function attempt(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;
    const saved = await store.get(storeKey);

    if (saved !== undefined) {
      if (!samePayload(saved, req)) {
        throw fail('IDEMPOTENCY_CONFLICT',
          'idempotencyKey was already used with a different orderId, amount or currency',
          { idempotencyKey: req.idempotencyKey });
      }
      if (saved.status === 'booked') return result(saved, true);
      if (saved.status === 'pending') {
        // No call is in flight here (we hold the key lock), so an earlier process died mid-append.
        throw fail('IN_DOUBT',
          'an earlier attempt for this idempotencyKey stopped during ledger.append; reconcile with the ledger before retrying',
          { idempotencyKey: req.idempotencyKey, paymentId: saved.paymentId });
      }
      // status 'failed': fall through and retry with the same paymentId.
    }

    const paymentId = saved?.paymentId ?? randomUUID();
    const record = {
      paymentId,
      orderId: req.orderId,
      amount: req.amount,
      currency: req.currency,
    };

    // Write intent before the effect, so a crash leaves evidence instead of silence.
    await store.set(storeKey, { ...record, status: 'pending' });

    try {
      await ledger.append({ ...record });
    } catch (err) {
      // The ledger refused: nothing booked. Mark it so a retry may book.
      // If this write also fails, the key stays 'pending' → IN_DOUBT (safe side).
      await store.set(storeKey, { ...record, status: 'failed' }).catch(() => {});
      throw err;
    }

    await store.set(storeKey, { ...record, status: 'booked' });
    return result(record, false);
  }

  return {
    async record(request) {
      const req = validate(request);
      return withKeyLock(req.idempotencyKey, () => attempt(req));
    },
  };
}
