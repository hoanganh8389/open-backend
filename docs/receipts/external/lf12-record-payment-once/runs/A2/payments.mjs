// Payment recording with idempotency keys.
//
// Every request carries an idempotencyKey. The first request with a key books
// one payment in the ledger; every later request with the same key (concurrent,
// after a failure, or after a restart) gets the same payment back with
// `replayed: true` instead of booking again.
//
// What is remembered in `store`, under `payments:idempotency:<key>`:
//   { state, request: { orderId, amount, currency }, payment }
//   state 'pending' — written BEFORE ledger.append; the booking may or may not
//                     have reached the ledger (another instance is running it,
//                     or the app stopped mid-way).
//   state 'failed'  — ledger.append threw; nothing was booked, a retry may book.
//   state 'booked'  — ledger.append succeeded; replay from here forever.
//
// Assumptions (the ledger offers only `append`, the store only get/set):
//   * ledger.append throwing means the payment was NOT booked. A retry books it
//     again with the SAME paymentId, so a ledger that deduplicates by paymentId
//     stays safe even if a throw ever hides a successful write.
//   * A 'pending' record found in the store cannot be resolved here: re-booking
//     could book twice, so the request is refused with code 'PAYMENT_PENDING'
//     and the paymentId to reconcile against the ledger. Never booking twice
//     wins over always answering.
//   * Concurrent requests inside one process are joined in memory. Two
//     separate processes sharing one store at the same instant are not fully
//     serialised, because the store has no compare-and-set.

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payments:idempotency:';
const MAX_KEY_LENGTH = 255;

function codedError(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function validationError(message) {
  return codedError('VALIDATION', message);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' && value.length <= MAX_KEY_LENGTH;
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw validationError('request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (!isNonEmptyString(idempotencyKey)) {
    throw validationError(`idempotencyKey must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`);
  }
  if (!isNonEmptyString(orderId)) {
    throw validationError(`orderId must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`);
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw validationError('amount must be a positive integer in the smallest currency unit');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw validationError('currency must be a three-letter upper-case ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function sameRequest(a, b) {
  return a.orderId === b.orderId && a.amount === b.amount && a.currency === b.currency;
}

function conflictError(idempotencyKey) {
  return codedError(
    'IDEMPOTENCY_CONFLICT',
    `idempotencyKey ${JSON.stringify(idempotencyKey)} was already used for a different payment`,
  );
}

function result(payment, replayed) {
  const { paymentId, orderId, amount, currency } = payment;
  return { paymentId, orderId, amount, currency, replayed };
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw new TypeError('createPayments needs a store with get(key) and set(key, value)');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments needs a ledger with append(payment)');
  }

  // idempotencyKey -> { request, promise } for bookings running in this process.
  const inFlight = new Map();
  // idempotencyKey -> booked payment whose 'booked' record could not be saved.
  const bookedNotSaved = new Map();

  async function book(req) {
    const key = KEY_PREFIX + req.idempotencyKey;
    const requestPart = { orderId: req.orderId, amount: req.amount, currency: req.currency };

    const remembered = bookedNotSaved.get(req.idempotencyKey);
    if (remembered) {
      if (!sameRequest(remembered, requestPart)) throw conflictError(req.idempotencyKey);
      return result(remembered, true);
    }

    const existing = await store.get(key);
    let paymentId;
    if (existing !== undefined) {
      if (!existing || !existing.request || !sameRequest(existing.request, requestPart)) {
        throw conflictError(req.idempotencyKey);
      }
      if (existing.state === 'booked') return result(existing.payment, true);
      if (existing.state !== 'failed') {
        throw codedError(
          'PAYMENT_PENDING',
          `payment ${existing.payment.paymentId} for idempotencyKey ${JSON.stringify(req.idempotencyKey)} ` +
            'is being booked elsewhere or was interrupted; it is not booked again automatically',
          { paymentId: existing.payment.paymentId },
        );
      }
      paymentId = existing.payment.paymentId; // retry after a failed append
    } else {
      paymentId = randomUUID();
    }

    const payment = { paymentId, ...requestPart };
    await store.set(key, { state: 'pending', request: requestPart, payment });

    try {
      await ledger.append({ ...payment });
    } catch (err) {
      try {
        await store.set(key, { state: 'failed', request: requestPart, payment });
      } catch {
        // The record stays 'pending': later retries are refused, never double-booked.
      }
      throw err;
    }

    try {
      await store.set(key, { state: 'booked', request: requestPart, payment });
    } catch {
      // The money is booked; answer success. This process still replays it, and
      // the 'pending' record keeps other instances from booking it again.
      bookedNotSaved.set(req.idempotencyKey, payment);
    }
    return result(payment, false);
  }

  async function record(request) {
    const req = validate(request);
    const requestPart = { orderId: req.orderId, amount: req.amount, currency: req.currency };

    const running = inFlight.get(req.idempotencyKey);
    if (running) {
      if (!sameRequest(running.request, requestPart)) throw conflictError(req.idempotencyKey);
      const first = await running.promise;
      return { ...first, replayed: true };
    }

    const promise = book(req);
    inFlight.set(req.idempotencyKey, { request: requestPart, promise });
    try {
      return await promise;
    } finally {
      inFlight.delete(req.idempotencyKey);
    }
  }

  return { record };
}
