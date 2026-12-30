// Payment recording with idempotency keys.
//
// Guarantee: for one idempotencyKey, `ledger.append` books at most one payment, and a
// retry books it when the earlier attempt provably did not. Every attempt for a key
// reuses the same paymentId, so a ledger that deduplicates on paymentId is also safe.
//
// State kept in `store` under `payment:<idempotencyKey>`:
//   pending -> written before ledger.append; the outcome is not known yet
//   failed  -> ledger.append threw, so nothing was booked; a retry books again
//   booked  -> ledger.append succeeded; retries replay the stored result
//
// A `pending` record found by another instance (the app crashed or was killed while
// booking) is "in doubt": the ledger may or may not hold the payment. Booking again
// could book twice, so `record` refuses with code 'IN_DOUBT' unless the ledger offers
// `has(paymentId)` to check. An operator who has checked the ledger settles it with
// `resolve(idempotencyKey, { booked })`.
//
// Limit: the store has no atomic compare-and-set, so two *processes* that receive the
// same key at the same instant cannot be serialised here. Within one process (also
// across several createPayments instances on the same store object) duplicates wait
// for the first attempt.

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payment:';
const MAX_TEXT = 200;
const CURRENCY = /^[A-Z]{3}$/;

// Shared per store object, so two instances in one process do not race each other.
const inflightByStore = new WeakMap();
// Records whose store.set failed: the latest truth we know but could not persist.
const unsavedByStore = new WeakMap();

function mapFor(registry, store) {
  let map = registry.get(store);
  if (!map) {
    map = new Map();
    registry.set(store, map);
  }
  return map;
}

function fail(code, message, extra = {}) {
  return Object.assign(new Error(message), { code }, extra);
}

function requireText(value, field) {
  if (typeof value !== 'string' || value.trim() === '') {
    throw fail('VALIDATION', `${field} must be a non-empty string`, { field });
  }
  if (value.length > MAX_TEXT) {
    throw fail('VALIDATION', `${field} must be at most ${MAX_TEXT} characters`, { field });
  }
  return value;
}

function validateRequest(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw fail('VALIDATION', 'request must be an object', { field: 'request' });
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  requireText(idempotencyKey, 'idempotencyKey');
  requireText(orderId, 'orderId');
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be a positive integer in the smallest currency unit', {
      field: 'amount',
    });
  }
  if (typeof currency !== 'string' || !CURRENCY.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter upper-case ISO 4217 code', {
      field: 'currency',
    });
  }
  return { idempotencyKey, orderId, amount, currency };
}

function sameRequest(a, b) {
  return a.orderId === b.orderId && a.amount === b.amount && a.currency === b.currency;
}

function assertSameRequest(saved, req) {
  if (!sameRequest(saved, req)) {
    throw fail(
      'IDEMPOTENCY_CONFLICT',
      `idempotencyKey ${JSON.stringify(req.idempotencyKey)} was already used for a different payment`,
      { idempotencyKey: req.idempotencyKey },
    );
  }
}

function result(rec, replayed) {
  const { paymentId, orderId, amount, currency } = rec;
  return { paymentId, orderId, amount, currency, replayed };
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw new TypeError('createPayments needs a store with get(key) and set(key, value)');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments needs a ledger with append(payment)');
  }
  const inflight = mapFor(inflightByStore, store);
  const unsaved = mapFor(unsavedByStore, store);

  async function load(key) {
    const local = unsaved.get(key);
    if (local) {
      // Try again to persist what we know; keep it in memory if the store still fails.
      try {
        await store.set(key, local);
        unsaved.delete(key);
      } catch {}
      return local;
    }
    return store.get(key);
  }

  async function save(key, rec, { mustPersist }) {
    try {
      await store.set(key, rec);
      unsaved.delete(key);
    } catch (err) {
      if (mustPersist) throw err;
      unsaved.set(key, rec);
    }
  }

  async function book(req, key) {
    const saved = await load(key);
    let paymentId;
    if (saved) {
      assertSameRequest(saved, req);
      if (saved.status === 'booked') return result(saved, true);
      if (saved.status === 'pending') {
        if (typeof ledger.has !== 'function') {
          throw fail(
            'IN_DOUBT',
            `payment ${saved.paymentId} was being booked when an earlier run stopped; ` +
              'check the ledger and settle it with resolve()',
            { idempotencyKey: req.idempotencyKey, paymentId: saved.paymentId },
          );
        }
        if (await ledger.has(saved.paymentId)) {
          await save(key, { ...saved, status: 'booked', updatedAt: Date.now() }, { mustPersist: false });
          return result(saved, true);
        }
      }
      paymentId = saved.paymentId; // failed, or pending and not in the ledger
    } else {
      paymentId = randomUUID();
    }

    const payment = { paymentId, orderId: req.orderId, amount: req.amount, currency: req.currency };
    const base = { idempotencyKey: req.idempotencyKey, ...payment };

    // Without a persisted marker a crash after booking would let a retry book twice.
    await save(key, { ...base, status: 'pending', updatedAt: Date.now() }, { mustPersist: true });

    try {
      await ledger.append({ ...payment });
    } catch (err) {
      await save(key, { ...base, status: 'failed', updatedAt: Date.now() }, { mustPersist: false });
      throw err;
    }

    await save(key, { ...base, status: 'booked', updatedAt: Date.now() }, { mustPersist: false });
    return { ...payment, replayed: false };
  }

  async function record(request) {
    const req = validateRequest(request);
    const key = KEY_PREFIX + req.idempotencyKey;

    const running = inflight.get(key);
    if (running) {
      assertSameRequest(running.req, req);
      return { ...(await running.promise), replayed: true };
    }

    // Registered synchronously, before any await, so a concurrent duplicate sees it.
    const promise = book(req, key);
    inflight.set(key, { req, promise });
    try {
      return await promise;
    } finally {
      inflight.delete(key);
    }
  }

  // Settle an in-doubt payment after checking the ledger by hand:
  // booked: true replays it from now on, booked: false lets the next retry book it.
  async function resolve(idempotencyKey, { booked } = {}) {
    requireText(idempotencyKey, 'idempotencyKey');
    if (typeof booked !== 'boolean') {
      throw fail('VALIDATION', 'booked must be true or false', { field: 'booked' });
    }
    const key = KEY_PREFIX + idempotencyKey;
    if (inflight.has(key)) {
      throw fail('IN_PROGRESS', 'this payment is being booked right now', { idempotencyKey });
    }
    const saved = await load(key);
    if (!saved) throw fail('NOT_FOUND', 'no payment for this idempotencyKey', { idempotencyKey });
    if (saved.status !== 'pending') {
      throw fail('NOT_IN_DOUBT', `payment is ${saved.status}, not in doubt`, { idempotencyKey });
    }
    const rec = { ...saved, status: booked ? 'booked' : 'failed', updatedAt: Date.now() };
    await save(key, rec, { mustPersist: true });
    return result(rec, true);
  }

  return { record, resolve };
}
