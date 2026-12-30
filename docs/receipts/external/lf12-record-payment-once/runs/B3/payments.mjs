// Payment recording with idempotency.
// Follows Silk hoanganh8389/open-silk:trust.idempotency@0.1.0 (R01): a retry after
// an error, a timeout or a crash must not duplicate the business effect
// (here: a payment booked in the ledger).
//
// Durable state per idempotency key, kept in `store`:
//   { state: 'pending', paymentId, orderId, amount, currency }  booking attempt started
//   { state: 'done',    paymentId, orderId, amount, currency }  booked in the ledger
//   { state: 'failed',  paymentId, orderId, amount, currency }  ledger.append threw: not booked
//
// The record is written as 'pending' BEFORE ledger.append, so no process can ever
// book a payment the store does not know about. A 'pending' record that this
// process is not working on belongs to another live process, or to one that
// crashed mid-booking. Whether the ledger booked it is then unknown, so it is never
// booked again blindly: the call is refused with code 'IN_PROGRESS' (retry later;
// a crashed attempt needs reconciliation against the ledger by its paymentId).
// paymentId is derived from the idempotency key, so it is the same in every
// attempt and every process.

import { createHash } from 'node:crypto';

const KEY_PREFIX = 'payments:idempotency:';
const MAX_KEY_LENGTH = 255;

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
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter upper-case ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

export function paymentIdFor(idempotencyKey) {
  return 'pay_' + createHash('sha256').update(idempotencyKey, 'utf8').digest('hex').slice(0, 32);
}

function samePayment(a, b) {
  return a.orderId === b.orderId && a.amount === b.amount && a.currency === b.currency;
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw fail('VALIDATION', 'store with get/set is required');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw fail('VALIDATION', 'ledger with append is required');
  }

  // Attempts running in this process, by idempotency key. Checked and filled
  // synchronously, so concurrent calls with one key share a single attempt.
  const inFlight = new Map();
  // Outcomes this process knows but could not persist (store.set failed).
  const known = new Map();

  async function attempt(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;
    const payment = {
      paymentId: paymentIdFor(req.idempotencyKey),
      orderId: req.orderId,
      amount: req.amount,
      currency: req.currency,
    };

    const local = known.get(req.idempotencyKey);
    const saved = local ?? (await store.get(storeKey));

    if (saved !== undefined) {
      if (!samePayment(saved, payment)) {
        throw fail('IDEMPOTENCY_CONFLICT', 'idempotencyKey was already used for a different payment', {
          idempotencyKey: req.idempotencyKey,
        });
      }
      if (saved.state === 'done') {
        return { payment: { ...payment, paymentId: saved.paymentId }, replayed: true };
      }
      if (saved.state === 'pending') {
        throw fail('IN_PROGRESS', 'a booking for this idempotencyKey is in progress or in doubt; retry later', {
          idempotencyKey: req.idempotencyKey,
          paymentId: saved.paymentId,
        });
      }
      // 'failed': the ledger refused it, nothing was booked: safe to try again.
    }

    // Durable intent first: from here on no other attempt will book this key blindly.
    await store.set(storeKey, { state: 'pending', ...payment });
    known.delete(req.idempotencyKey);

    try {
      await ledger.append({ ...payment });
    } catch (err) {
      try {
        await store.set(storeKey, { state: 'failed', ...payment });
      } catch {
        known.set(req.idempotencyKey, { state: 'failed', ...payment });
      }
      throw err;
    }

    try {
      await store.set(storeKey, { state: 'done', ...payment });
    } catch {
      // Booked, but the store did not take it: remember it here so retries in this
      // process replay; the 'pending' record keeps other processes from re-booking.
      known.set(req.idempotencyKey, { state: 'done', ...payment });
    }
    return { payment, replayed: false };
  }

  async function record(request) {
    const req = validate(request);
    const key = req.idempotencyKey;

    const running = inFlight.get(key);
    if (running) {
      // Same attempt, same outcome: its error, or its payment as a replay.
      const { payment } = await running;
      if (!samePayment(payment, req)) {
        throw fail('IDEMPOTENCY_CONFLICT', 'idempotencyKey was already used for a different payment', {
          idempotencyKey: key,
        });
      }
      return { ...payment, replayed: true };
    }

    const p = attempt(req);
    inFlight.set(key, p);
    try {
      const { payment, replayed } = await p;
      return { ...payment, replayed };
    } finally {
      inFlight.delete(key);
    }
  }

  return { record };
}
