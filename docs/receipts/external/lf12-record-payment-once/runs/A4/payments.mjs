// Payment recording with idempotency keys.
//
// Guarantee: a payment is passed to `ledger.append` at most once per
// successful booking, and a retry with the same `idempotencyKey` never books
// it a second time. How each case is handled:
//
// - Retry after success (same or new process): the stored record says
//   `booked`, so the saved payment comes back with `replayed: true`.
// - Retry while the first call is still running in the same process: calls
//   for one key run one after another, so the retry waits and then replays.
// - Retry after `ledger.append` threw: the throw means nothing was booked, so
//   the retry appends again with the same `paymentId`.
// - `ledger.append` succeeded but saving `booked` to the store failed: this
//   process remembers the booking, returns it, and saves it again on the next
//   call for that key.
// - A record is still `pending` when a call starts and this process is not the
//   one running it (another process is booking it, or a process stopped during
//   `ledger.append`): the outcome cannot be known from the store alone, so the
//   call is refused with code `IN_PROGRESS` instead of risking a second
//   booking. The error carries the `paymentId` so it can be reconciled
//   against the ledger.
//
// Limit: the store only offers get/set (no compare-and-set), so two processes
// that receive the same new key at the very same moment cannot be told apart.
// Within one process this cannot happen.

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payments:idempotency:';
const MAX_ID_LENGTH = 255;

function codedError(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function validationError(message) {
  return codedError('VALIDATION', message);
}

function isNonEmptyId(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= MAX_ID_LENGTH;
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw validationError('request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (!isNonEmptyId(idempotencyKey)) {
    throw validationError(`idempotencyKey must be a non-empty string of at most ${MAX_ID_LENGTH} characters`);
  }
  if (!isNonEmptyId(orderId)) {
    throw validationError(`orderId must be a non-empty string of at most ${MAX_ID_LENGTH} characters`);
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw validationError('amount must be a positive integer in the smallest currency unit');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw validationError('currency must be a three-letter upper-case ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function sameRequest(stored, req) {
  return stored.orderId === req.orderId && stored.amount === req.amount && stored.currency === req.currency;
}

function toPayment(record) {
  const { paymentId, orderId, amount, currency } = record;
  return { paymentId, orderId, amount, currency };
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw validationError('store with get and set is required');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw validationError('ledger with append is required');
  }

  // Per-key queue: calls for the same key run one after another.
  const queues = new Map();
  // Keys whose `pending` record this process knows was not booked (the ledger
  // threw, but saving `failed` to the store also failed).
  const knownUnbooked = new Set();
  // Bookings that succeeded but could not be saved as `booked` yet.
  const unsaved = new Map();

  async function recordOnce(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;

    const remembered = unsaved.get(req.idempotencyKey);
    if (remembered) {
      if (!sameRequest(remembered, req)) throw conflict(req);
      await store.set(storeKey, remembered);
      unsaved.delete(req.idempotencyKey);
      return { ...toPayment(remembered), replayed: true };
    }

    let record = await store.get(storeKey);

    if (record !== undefined && record !== null) {
      if (!sameRequest(record, req)) throw conflict(req);
      if (record.state === 'booked') {
        return { ...toPayment(record), replayed: true };
      }
      if (record.state === 'pending' && !knownUnbooked.has(req.idempotencyKey)) {
        throw codedError(
          'IN_PROGRESS',
          `payment for idempotencyKey ${JSON.stringify(req.idempotencyKey)} is still in progress or its outcome is unknown`,
          { paymentId: record.paymentId, retryable: true },
        );
      }
      // state 'failed' (the ledger threw, so nothing was booked): append again
      // with the same paymentId.
    } else {
      record = {
        paymentId: `pay_${randomUUID()}`,
        orderId: req.orderId,
        amount: req.amount,
        currency: req.currency,
      };
    }

    const pending = { ...toPayment(record), state: 'pending', attempts: (record.attempts ?? 0) + 1 };
    await store.set(storeKey, pending);
    knownUnbooked.delete(req.idempotencyKey);

    try {
      await ledger.append(toPayment(pending));
    } catch (err) {
      try {
        await store.set(storeKey, { ...pending, state: 'failed', lastError: String(err?.message ?? err) });
      } catch {
        // The record stays `pending`. This process knows it was not booked;
        // after a restart a call refuses with IN_PROGRESS rather than guess.
        knownUnbooked.add(req.idempotencyKey);
      }
      throw err;
    }

    const booked = { ...toPayment(pending), state: 'booked', attempts: pending.attempts };
    try {
      await store.set(storeKey, booked);
    } catch {
      unsaved.set(req.idempotencyKey, booked);
    }
    return { ...toPayment(booked), replayed: false };
  }

  function conflict(req) {
    return codedError(
      'IDEMPOTENCY_CONFLICT',
      `idempotencyKey ${JSON.stringify(req.idempotencyKey)} was already used for a different payment`,
    );
  }

  async function record(request) {
    const req = validate(request);
    const previous = queues.get(req.idempotencyKey) ?? Promise.resolve();
    const run = previous.catch(() => {}).then(() => recordOnce(req));
    const tail = run.catch(() => {});
    queues.set(req.idempotencyKey, tail);
    tail.then(() => {
      if (queues.get(req.idempotencyKey) === tail) queues.delete(req.idempotencyKey);
    });
    return run;
  }

  return { record };
}
