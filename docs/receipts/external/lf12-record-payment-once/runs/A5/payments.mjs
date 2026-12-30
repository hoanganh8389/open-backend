// Payment recording with idempotency keys.
//
// Each idempotency key moves through these states in `store`
// (key `payment:<idempotencyKey>`):
//
//   (none) --> pending --append ok--> booked
//                 |
//                 +--append threw--> failed --retry--> pending ...
//
// - `pending` is written BEFORE `ledger.append`, so after a restart we can
//   tell that an append may have happened.
// - A `pending` record found by a fresh instance is "in doubt": the process
//   died between starting the append and recording its outcome, and the
//   ledger offers no way to check. Booking again could book twice, so the
//   request is refused with code PAYMENT_IN_DOUBT and the stable paymentId,
//   to be settled by checking the ledger (reconciliation).
// - A `failed` record means `ledger.append` threw, which this module takes to
//   mean the payment was NOT booked. A retry appends again with the same
//   paymentId.
// - Inside one process, calls for the same key are serialised, so concurrent
//   retries wait for the first call and then replay its result.
//
// Limits: `store` has no compare-and-set, so two processes running at the
// same time against the same store are not protected from each other; run
// one writer per store (or give the store an atomic set-if-absent).

import { randomUUID } from 'node:crypto';

const KEY_PREFIX = 'payment:';
const CURRENCY = /^[A-Z]{3}$/;

function fail(code, message, extra = {}) {
  const err = new Error(message);
  err.code = code;
  Object.assign(err, extra);
  return err;
}

function nonEmptyString(v) {
  return typeof v === 'string' && v.trim() !== '';
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw fail('VALIDATION', 'request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (!nonEmptyString(idempotencyKey)) {
    throw fail('VALIDATION', 'idempotencyKey must be a non-empty string', { field: 'idempotencyKey' });
  }
  if (!nonEmptyString(orderId)) {
    throw fail('VALIDATION', 'orderId must be a non-empty string', { field: 'orderId' });
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be a positive integer in the smallest currency unit', { field: 'amount' });
  }
  if (typeof currency !== 'string' || !CURRENCY.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter upper-case ISO 4217 code', { field: 'currency' });
  }
  return { idempotencyKey, orderId, amount, currency };
}

function sameRequest(rec, req) {
  return rec.orderId === req.orderId && rec.amount === req.amount && rec.currency === req.currency;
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

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw new TypeError('createPayments needs a store with get and set');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments needs a ledger with append');
  }

  // Per-key queue: the tail promise of the calls running for that key.
  const queues = new Map();
  // Outcomes this process knows but could not save to the store
  // (a store.set failed). They take priority over what the store says.
  const known = new Map();

  function serialise(key, task) {
    const prev = queues.get(key) ?? Promise.resolve();
    const run = prev.then(task, task);
    const tail = run.then(() => {}, () => {});
    queues.set(key, tail);
    tail.then(() => {
      if (queues.get(key) === tail) queues.delete(key);
    });
    return run;
  }

  async function save(storeKey, rec) {
    try {
      await store.set(storeKey, rec);
      known.delete(storeKey);
    } catch (err) {
      known.set(storeKey, rec);
      throw err;
    }
  }

  async function handle(req) {
    const storeKey = KEY_PREFIX + req.idempotencyKey;
    let rec = known.get(storeKey) ?? (await store.get(storeKey));

    if (rec !== undefined) {
      if (!sameRequest(rec, req)) {
        throw fail(
          'IDEMPOTENCY_CONFLICT',
          'idempotencyKey was already used for a different payment',
          { paymentId: rec.paymentId },
        );
      }
      if (rec.state === 'booked') {
        if (known.has(storeKey)) await save(storeKey, rec).catch(() => {});
        return result(rec, true);
      }
      if (rec.state === 'pending') {
        throw fail(
          'PAYMENT_IN_DOUBT',
          'an earlier attempt stopped while booking this payment; check the ledger for this paymentId before retrying',
          { paymentId: rec.paymentId },
        );
      }
      // state 'failed': the previous append threw, so book it now.
    } else {
      rec = {
        paymentId: randomUUID(),
        orderId: req.orderId,
        amount: req.amount,
        currency: req.currency,
      };
    }

    const base = {
      paymentId: rec.paymentId,
      orderId: rec.orderId,
      amount: rec.amount,
      currency: rec.currency,
    };

    // If this throws, nothing has been booked; the old state (if any) stands.
    await store.set(storeKey, { ...base, state: 'pending' });
    known.delete(storeKey);

    try {
      await ledger.append({ ...base });
    } catch (err) {
      await save(storeKey, { ...base, state: 'failed' }).catch(() => {});
      throw err;
    }

    const booked = { ...base, state: 'booked' };
    // The payment is booked. If saving that fails, this process still
    // remembers it; we report success rather than invite a second booking.
    await save(storeKey, booked).catch(() => {});
    return result(booked, false);
  }

  return {
    async record(request) {
      const req = validate(request);
      return serialise(req.idempotencyKey, () => handle(req));
    },
  };
}
