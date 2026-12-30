// Payment recording with idempotent retries.
//
// Rules applied (Open Backend Silks, core v0.9.18):
//   trust.idempotency R01 (TS-03): a retry after an error, timeout or crash
//     never books the payment a second time.
//   trust.effect-uniqueness R01 (DI-02): one idempotency key yields at most one
//     booked payment, and every successful answer for that key carries the same
//     paymentId and the same content. Reusing a key with different content is
//     refused instead of being booked or silently answered with the old payment.
//
// State kept in `store` under `payments:idem:<idempotencyKey>`:
//   { status: 'pending', paymentId, orderId, amount, currency, startedAt }
//       written BEFORE ledger.append (intent record)
//   { status: 'booked',  paymentId, orderId, amount, currency, bookedAt }
//       written AFTER ledger.append succeeded
//   (no record / status 'failed') -> not booked, a retry may book it.
//
// Contract assumed from the task: ledger.append either books the payment and
// resolves, or throws and has booked nothing. The paymentId is derived from the
// idempotency key, so every attempt for one key sends the same paymentId and a
// ledger that deduplicates by paymentId stays safe even if that assumption fails.

import { createHash } from 'node:crypto';

const KEY_PREFIX = 'payments:idem:';
const MAX_KEY_LENGTH = 255;

// In-flight attempts, shared by every createPayments instance that uses the same
// store object in this process (e.g. an app "restarted" while the first request
// is still running). Keyed by store, then by idempotency key.
const inflightByStore = new WeakMap();

function codedError(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function validate(request) {
  const fail = (msg) => {
    throw codedError('VALIDATION', msg);
  };
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    fail('request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '') {
    fail('idempotencyKey must be a non-empty string');
  }
  if (idempotencyKey.length > MAX_KEY_LENGTH) {
    fail(`idempotencyKey must be at most ${MAX_KEY_LENGTH} characters`);
  }
  if (typeof orderId !== 'string' || orderId.trim() === '') {
    fail('orderId must be a non-empty string');
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    fail('amount must be an integer number of the smallest currency unit, greater than 0');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    fail('currency must be a 3-letter upper-case ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function paymentIdFor(idempotencyKey) {
  return 'pay_' + createHash('sha256').update(idempotencyKey, 'utf8').digest('hex').slice(0, 32);
}

function sameContent(a, b) {
  return a.orderId === b.orderId && a.amount === b.amount && a.currency === b.currency;
}

function conflict(idempotencyKey) {
  return codedError(
    'IDEMPOTENCY_CONFLICT',
    `idempotencyKey "${idempotencyKey}" was already used for a different payment`,
  );
}

function result(rec, replayed) {
  return {
    paymentId: rec.paymentId,
    orderId: rec.orderId,
    amount: rec.amount,
    currency: rec.currency,
    replayed,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * @param {{ store: { get(key: string): Promise<any>, set(key: string, value: any): Promise<void> },
 *           ledger: { append(payment: object): Promise<any> } }} deps
 * @param {{ pendingWaitMs?: number, pollMs?: number }} [options]
 *   How long a request waits for a 'pending' record left by an attempt this
 *   process does not own (another process, or one that crashed) before it gives
 *   up with code 'IN_DOUBT' instead of risking a second booking.
 */
export function createPayments({ store, ledger } = {}, options = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw codedError('VALIDATION', 'store with get() and set() is required');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw codedError('VALIDATION', 'ledger with append() is required');
  }
  const pendingWaitMs = options.pendingWaitMs ?? 2000;
  const pollMs = options.pollMs ?? 20;

  let inflight = inflightByStore.get(store);
  if (!inflight) {
    inflight = new Map();
    inflightByStore.set(store, inflight);
  }

  async function attempt(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;
    const deadline = Date.now() + pendingWaitMs;

    for (;;) {
      const rec = await store.get(storeKey);

      if (rec && rec.status === 'booked') {
        if (!sameContent(rec, req)) throw conflict(req.idempotencyKey);
        return result(rec, true);
      }

      if (rec && rec.status === 'pending') {
        if (!sameContent(rec, req)) throw conflict(req.idempotencyKey);
        // Someone outside this process's in-flight map started this booking.
        // Booking again could double it, so wait for it to settle.
        if (Date.now() >= deadline) {
          throw codedError(
            'IN_DOUBT',
            `payment for idempotencyKey "${req.idempotencyKey}" is pending from an earlier attempt ` +
              'that did not finish; it must be reconciled with the ledger before it can be retried',
            { paymentId: rec.paymentId },
          );
        }
        await sleep(pollMs);
        continue;
      }

      // No record, or an earlier attempt failed without booking: book it now.
      const payment = {
        paymentId: rec?.paymentId ?? paymentIdFor(req.idempotencyKey),
        orderId: req.orderId,
        amount: req.amount,
        currency: req.currency,
      };
      if (rec && rec.status === 'failed' && !sameContent(rec, req)) {
        // A failed attempt booked nothing, but the key stays bound to its content.
        throw conflict(req.idempotencyKey);
      }

      // Intent first: if we crash after append, the next attempt sees 'pending'
      // and refuses to book again instead of double booking.
      await store.set(storeKey, { status: 'pending', ...payment, startedAt: new Date().toISOString() });

      try {
        await ledger.append({ ...payment });
      } catch (err) {
        // The ledger refused: nothing booked, so a retry may book it.
        await store.set(storeKey, { status: 'failed', ...payment, failedAt: new Date().toISOString() });
        throw err;
      }

      try {
        await store.set(storeKey, { status: 'booked', ...payment, bookedAt: new Date().toISOString() });
      } catch (err) {
        // Booked in the ledger but not marked: the record stays 'pending', so a
        // retry answers IN_DOUBT rather than booking twice.
        throw codedError(
          'IN_DOUBT',
          `payment ${payment.paymentId} was booked but its state could not be saved`,
          { paymentId: payment.paymentId, cause: err },
        );
      }
      return result(payment, false);
    }
  }

  return {
    async record(request) {
      const req = validate(request);

      const running = inflight.get(req.idempotencyKey);
      if (running) {
        if (!sameContent(running.req, req)) throw conflict(req.idempotencyKey);
        const res = await running.promise;
        return { ...res, replayed: true };
      }

      const promise = attempt(req);
      inflight.set(req.idempotencyKey, { req, promise });
      try {
        return await promise;
      } finally {
        inflight.delete(req.idempotencyKey);
      }
    },
  };
}
