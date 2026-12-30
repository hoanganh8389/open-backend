// Payment recording with idempotency, safe across several servers that share
// one `store` and one `ledger`.
//
// How exactly-once is achieved
// ----------------------------
// For every idempotencyKey there is one record in the store, created with the
// atomic `setIfAbsent`. Whoever creates it (on any server) is the only caller
// allowed to call `ledger.append` for that key. Everyone else reads the record:
//
//   { state: 'pending', paymentId, orderId, amount, currency, startedAt }
//       a call is booking right now (or crashed while booking, see below)
//   { state: 'done', paymentId, orderId, amount, currency, bookedAt }
//       booked; every later request with the key gets this result back
//
// If `ledger.append` throws, nothing was booked: the record is deleted so the
// next retry books it. If the process dies between creating the record and
// writing `done`, the store cannot tell whether the ledger booked the payment.
// Booking again could book it twice, so such a key is never booked again
// automatically: retries get an `IN_DOUBT` error carrying the paymentId. An
// operator looks that paymentId up in the ledger, then either writes the
// `done` record (it was booked) or deletes the key (it was not) so the next
// retry books it.
//
// Errors: `VALIDATION` (bad input), `IDEMPOTENCY_CONFLICT` (key reused for a
// different order/amount/currency), `IN_PROGRESS` (a concurrent call with the
// key is still booking; retry later), `IN_DOUBT` (see above); anything
// `ledger.append` throws is passed through unchanged and the key is released.

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payments:idempotency:';

function codedError(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

const validationError = (message) => codedError('VALIDATION', message);

function isNonEmptyString(value, max) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function validateRequest(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw validationError('request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (!isNonEmptyString(idempotencyKey, 255)) {
    throw validationError('idempotencyKey must be a non-empty string of at most 255 characters');
  }
  if (!isNonEmptyString(orderId, 255)) {
    throw validationError('orderId must be a non-empty string of at most 255 characters');
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw validationError('amount must be an integer number of the smallest currency unit, greater than 0');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw validationError('currency must be a three-letter upper-case ISO 4217 code, e.g. "VND"');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function sameRequest(record, req) {
  return record.orderId === req.orderId && record.amount === req.amount && record.currency === req.currency;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * @param {object} deps
 * @param {{get: Function, set: Function, setIfAbsent: Function, delete: Function}} deps.store
 * @param {{append: Function}} deps.ledger
 * @param {object} [options]
 * @param {number} [options.waitTimeoutMs=10000] how long a duplicate request waits for a
 *   concurrent call with the same key to finish before failing with `IN_PROGRESS`
 * @param {number} [options.pollIntervalMs=20] how often a waiting duplicate re-reads the store
 * @param {number} [options.inDoubtAfterMs=60000] a pending record older than this is treated
 *   as left behind by a crashed server (`IN_DOUBT`); keep it well above the slowest ledger call
 * @param {() => number} [options.now=Date.now]
 * @param {() => string} [options.newPaymentId=randomUUID]
 */
export function createPayments({ store, ledger } = {}, options = {}) {
  for (const fn of ['get', 'set', 'setIfAbsent', 'delete']) {
    if (!store || typeof store[fn] !== 'function') throw validationError(`store.${fn} must be a function`);
  }
  if (!ledger || typeof ledger.append !== 'function') throw validationError('ledger.append must be a function');

  const {
    waitTimeoutMs = 10_000,
    pollIntervalMs = 20,
    inDoubtAfterMs = 60_000,
    now = Date.now,
    newPaymentId = randomUUID,
  } = options;

  function resultFrom(record, replayed) {
    return {
      paymentId: record.paymentId,
      orderId: record.orderId,
      amount: record.amount,
      currency: record.currency,
      replayed,
    };
  }

  // Store writes after a successful booking are retried a few times: losing the
  // `done` record would turn a booked payment into an in-doubt one.
  async function persistDone(key, record) {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await store.set(key, record);
        return;
      } catch (err) {
        lastError = err;
        await sleep(pollIntervalMs * (attempt + 1));
      }
    }
    // The payment is booked; the caller still gets success. Later retries of
    // this key will report IN_DOUBT until an operator reconciles it.
    void lastError;
  }

  async function book(key, req, pending) {
    try {
      await ledger.append({
        paymentId: pending.paymentId,
        orderId: req.orderId,
        amount: req.amount,
        currency: req.currency,
      });
    } catch (err) {
      // Not booked: release the key so a retry (here or on the other server) can book it.
      try {
        await store.delete(key);
      } catch {
        // If even the delete fails the record stays pending and becomes IN_DOUBT
        // later, which is safe (no double booking).
      }
      throw err;
    }
    await persistDone(key, { ...pending, state: 'done', bookedAt: now() });
    return resultFrom(pending, false);
  }

  async function record(request) {
    const req = validateRequest(request);
    const key = KEY_PREFIX + req.idempotencyKey;
    const deadline = now() + waitTimeoutMs;

    for (;;) {
      const pending = {
        state: 'pending',
        paymentId: newPaymentId(),
        orderId: req.orderId,
        amount: req.amount,
        currency: req.currency,
        startedAt: now(),
      };
      if (await store.setIfAbsent(key, pending)) {
        return book(key, req, pending);
      }

      const existing = await store.get(key);
      if (existing === undefined) continue; // released after a failed attempt: try to claim again

      if (!sameRequest(existing, req)) {
        throw codedError(
          'IDEMPOTENCY_CONFLICT',
          `idempotencyKey "${req.idempotencyKey}" was already used for a different payment`,
          { paymentId: existing.paymentId },
        );
      }
      if (existing.state === 'done') return resultFrom(existing, true);

      if (now() - existing.startedAt >= inDoubtAfterMs) {
        throw codedError(
          'IN_DOUBT',
          `payment ${existing.paymentId} for idempotencyKey "${req.idempotencyKey}" was interrupted; ` +
            'check the ledger for this paymentId before booking it again',
          { paymentId: existing.paymentId },
        );
      }
      if (now() >= deadline) {
        throw codedError(
          'IN_PROGRESS',
          `payment for idempotencyKey "${req.idempotencyKey}" is still being booked; retry later`,
          { paymentId: existing.paymentId },
        );
      }
      await sleep(pollIntervalMs);
    }
  }

  return { record };
}
