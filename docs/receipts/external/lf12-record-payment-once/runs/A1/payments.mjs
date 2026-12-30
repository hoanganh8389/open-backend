// Payment recording with idempotency keys.
//
// Every request is tracked in `store` under its idempotency key:
//
//   { status: 'pending' | 'failed' | 'booked', paymentId, orderId, amount, currency }
//
// 1. 'pending' is written BEFORE ledger.append, so the intent and the paymentId
//    survive a crash.
// 2. ledger.append succeeds -> 'booked'. A retry gets the stored result back
//    (replayed: true) and never touches the ledger again.
// 3. ledger.append throws -> 'failed'. A retry books again with the SAME
//    paymentId. This treats a throw from ledger.append as "not booked"; the
//    stable paymentId lets a ledger that dedupes by paymentId stay correct
//    even if a throw happened after the write.
// 4. A record still 'pending' when a request arrives means an earlier attempt
//    stopped between "pending" and "booked/failed" (crash, restart, or another
//    process still working on it). Whether the ledger has the payment is
//    unknown, so booking again could charge twice. The request is refused with
//    code 'PAYMENT_IN_DOUBT' until the entry is reconciled against the ledger.
//
// Requests with the same key are serialised per store inside this process,
// including across several createPayments instances that share one store
// (e.g. an app restart while the old instance is still finishing).

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payments:idempotency:';

// store -> Map<idempotencyKey, Promise> (tail of the per-key queue)
const queuesByStore = new WeakMap();
// store -> Map<idempotencyKey, record> for payments booked in this process
// whose 'booked' state could not be saved to the store.
const bookedFallbackByStore = new WeakMap();

function fail(code, message, extra) {
  const err = new Error(message);
  err.code = code;
  if (extra) Object.assign(err, extra);
  return err;
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw fail('VALIDATION', 'request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '') {
    throw fail('VALIDATION', 'idempotencyKey must be a non-empty string');
  }
  if (idempotencyKey.length > 255) {
    throw fail('VALIDATION', 'idempotencyKey must be at most 255 characters');
  }
  if (typeof orderId !== 'string' || orderId.trim() === '') {
    throw fail('VALIDATION', 'orderId must be a non-empty string');
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be a positive integer in the smallest currency unit');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter uppercase ISO 4217 code');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function sameRequest(record, req) {
  return (
    record.orderId === req.orderId &&
    record.amount === req.amount &&
    record.currency === req.currency
  );
}

function toPayment(record) {
  return {
    paymentId: record.paymentId,
    orderId: record.orderId,
    amount: record.amount,
    currency: record.currency,
  };
}

function mapFor(weakMap, store) {
  let map = weakMap.get(store);
  if (!map) {
    map = new Map();
    weakMap.set(store, map);
  }
  return map;
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw fail('VALIDATION', 'store with get/set is required');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw fail('VALIDATION', 'ledger with append is required');
  }

  const queues = mapFor(queuesByStore, store);
  const bookedFallback = mapFor(bookedFallbackByStore, store);

  // Run fn after every earlier task for the same key has settled.
  function serialise(key, fn) {
    const previous = queues.get(key) ?? Promise.resolve();
    const run = previous.then(fn, fn);
    const tail = run.catch(() => {});
    queues.set(key, tail);
    tail.then(() => {
      if (queues.get(key) === tail) queues.delete(key);
    });
    return run;
  }

  async function attempt(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;
    let record = bookedFallback.get(req.idempotencyKey) ?? (await store.get(storeKey));

    if (record) {
      if (!sameRequest(record, req)) {
        throw fail(
          'IDEMPOTENCY_CONFLICT',
          `idempotencyKey "${req.idempotencyKey}" was already used for a different payment`,
        );
      }
      if (record.status === 'booked') {
        return { ...toPayment(record), replayed: true };
      }
      if (record.status === 'pending') {
        throw fail(
          'PAYMENT_IN_DOUBT',
          `payment ${record.paymentId} for idempotencyKey "${req.idempotencyKey}" was started ` +
            'but its outcome is unknown; reconcile it with the ledger before retrying',
          { paymentId: record.paymentId },
        );
      }
      // status 'failed': retry below with the same paymentId.
    } else {
      record = { paymentId: randomUUID(), ...req };
      delete record.idempotencyKey;
    }

    const payment = toPayment(record);
    await store.set(storeKey, { status: 'pending', ...payment });

    try {
      await ledger.append({ ...payment });
    } catch (err) {
      try {
        await store.set(storeKey, { status: 'failed', ...payment });
      } catch {
        // Stays 'pending' -> later retries get PAYMENT_IN_DOUBT, never a double booking.
      }
      throw err;
    }

    const booked = { status: 'booked', ...payment };
    try {
      await store.set(storeKey, booked);
    } catch {
      // The money is booked; do not report a failure that would invite a
      // retry. Remember the result in this process so retries replay it.
      // After a restart the stored 'pending' makes retries PAYMENT_IN_DOUBT.
      bookedFallback.set(req.idempotencyKey, booked);
    }
    return { ...payment, replayed: false };
  }

  return {
    async record(request) {
      const req = validate(request);
      return serialise(req.idempotencyKey, () => attempt(req));
    },
  };
}
