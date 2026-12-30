// Payment recording with exactly-once booking per idempotencyKey.
//
// Silk rules applied (see receipt.json):
//   hoanganh8389/open-silk:trust.idempotency@0.1.0 R01 (TS-03): a retry after an
//     error, timeout, or restart never books the payment twice.
//   hoanganh8389/open-silk:trust.effect-uniqueness@0.1.0 R01 (DI-02): at most one
//     booked payment per idempotencyKey; every successful call for that key returns
//     the same payment for the same request content. Reusing a key with different
//     content is refused.
//
// How it works:
//   1. Validate the request.
//   2. Inside one process, calls with the same key share one in-flight promise, so a
//      duplicate that arrives while the first call is running waits for it.
//   3. The store holds one record per key: { status, fingerprint, payment }.
//      - 'booked'  -> replay the saved payment, no ledger call.
//      - 'pending' -> written BEFORE ledger.append. If another process (or this one
//                     after a restart) finds it, the earlier attempt may or may not
//                     have reached the ledger, so we refuse with code 'IN_DOUBT'
//                     instead of guessing. Booking again could book twice.
//      - 'failed'  -> ledger.append threw, which by the ledger contract means nothing
//                     was booked. A retry may try again with the same paymentId.
//   4. paymentId is derived from the key, so every attempt for one key carries the
//      same paymentId. A ledger that removes duplicates by paymentId gets an extra
//      safety net.

import { createHash } from 'node:crypto';

const KEY_PREFIX = 'payments:idempotency:';
const MAX_KEY_LENGTH = 200;
const CURRENCY_RE = /^[A-Z]{3}$/;

function fail(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw fail('VALIDATION', 'request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '' || idempotencyKey.length > MAX_KEY_LENGTH) {
    throw fail('VALIDATION', `idempotencyKey must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`);
  }
  if (typeof orderId !== 'string' || orderId.trim() === '') {
    throw fail('VALIDATION', 'orderId must be a non-empty string');
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be a safe integer greater than 0 (smallest currency unit)');
  }
  if (typeof currency !== 'string' || !CURRENCY_RE.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter uppercase ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function paymentIdFor(idempotencyKey) {
  return 'pay_' + createHash('sha256').update(idempotencyKey, 'utf8').digest('hex').slice(0, 32);
}

function fingerprintOf({ orderId, amount, currency }) {
  return JSON.stringify([orderId, amount, currency]);
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw new TypeError('createPayments needs a store with get and set');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments needs a ledger with append');
  }

  // key -> { fingerprint, promise } for calls running in this process.
  const inFlight = new Map();
  // key -> payment booked by this process. Used when the ledger accepted the payment
  // but saving 'booked' to the store failed, so retries here still replay.
  const bookedHere = new Map();

  async function bookOnce(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;
    const fingerprint = fingerprintOf(req);

    const local = bookedHere.get(req.idempotencyKey);
    if (local) {
      if (local.fingerprint !== fingerprint) {
        throw fail('IDEMPOTENCY_CONFLICT', 'idempotencyKey was already used for a different payment', {
          idempotencyKey: req.idempotencyKey,
        });
      }
      return { ...local.payment, replayed: true };
    }

    const existing = await store.get(storeKey);
    if (existing !== undefined) {
      if (existing.fingerprint !== fingerprint) {
        throw fail('IDEMPOTENCY_CONFLICT', 'idempotencyKey was already used for a different payment', {
          idempotencyKey: req.idempotencyKey,
        });
      }
      if (existing.status === 'booked') return { ...existing.payment, replayed: true };
      if (existing.status === 'pending') {
        throw fail('IN_DOUBT',
          'an earlier attempt for this idempotencyKey started but its outcome was not saved; ' +
          'check the ledger for paymentId before booking again', {
            idempotencyKey: req.idempotencyKey,
            paymentId: existing.payment.paymentId,
          });
      }
      // 'failed': nothing was booked, so try again below.
    }

    const payment = {
      paymentId: paymentIdFor(req.idempotencyKey),
      orderId: req.orderId,
      amount: req.amount,
      currency: req.currency,
    };

    // Save the intent first. If this throws, nothing was booked.
    await store.set(storeKey, { status: 'pending', fingerprint, payment });

    try {
      await ledger.append({ ...payment });
    } catch (err) {
      // The ledger refused, so nothing was booked. Let a retry try again.
      // If saving 'failed' also throws, the record stays 'pending' (IN_DOUBT), which is safe.
      try {
        await store.set(storeKey, { status: 'failed', fingerprint, payment });
      } catch { /* keep the original error */ }
      throw err;
    }

    const result = { ...payment, replayed: false };
    bookedHere.set(req.idempotencyKey, { fingerprint, payment });
    try {
      await store.set(storeKey, { status: 'booked', fingerprint, payment, bookedAt: new Date().toISOString() });
    } catch {
      // The payment IS booked. This process replays it from memory; other processes
      // see 'pending' and answer IN_DOUBT. Either way nothing is booked twice.
    }
    return result;
  }

  async function record(request) {
    const req = validate(request);
    const fingerprint = fingerprintOf(req);

    const running = inFlight.get(req.idempotencyKey);
    if (running) {
      if (running.fingerprint !== fingerprint) {
        throw fail('IDEMPOTENCY_CONFLICT', 'idempotencyKey is in use for a different payment', {
          idempotencyKey: req.idempotencyKey,
        });
      }
      // Wait for the first call. If it fails, this duplicate fails the same way and the
      // client retries later.
      const result = await running.promise;
      return { ...result, replayed: true };
    }

    const promise = bookOnce(req);
    inFlight.set(req.idempotencyKey, { fingerprint, promise });
    try {
      return await promise;
    } finally {
      inFlight.delete(req.idempotencyKey);
    }
  }

  return { record };
}
