// Payment recording with idempotency.
//
// Silks applied (see receipt.json):
//  - hoanganh8389/open-silk:trust.idempotency@0.1.0 R01 (TS-03): a retry after an error,
//    timeout or crash never books a payment twice.
//  - hoanganh8389/open-silk:trust.effect-uniqueness@0.1.0 R01 (DI-02): one idempotency key
//    gives at most one booked payment; every successful answer for that key carries the
//    same paymentId and the same content; reusing a key with other content is refused.
//
// How a key moves through the store (key `payment:<idempotencyKey>`):
//   (none) -> pending -> booked
//                    \-> failed -> pending -> ...   (ledger.append threw: not booked, retry allowed)
// `pending` is written BEFORE ledger.append and `booked` after it. A `pending` record found
// with no live attempt in this process means the process died (or the store failed) between
// the two writes, so nobody can tell whether the ledger booked it. Booking again could charge
// twice, so such a key is refused with code 'IN_DOUBT' until someone reconciles it with the
// ledger (see `resolveInDoubt`). The paymentId is derived from the idempotency key, so any
// re-send carries the same paymentId and a ledger that deduplicates on paymentId stays safe.

import { createHash } from 'node:crypto';

const CURRENCY = /^[A-Z]{3}$/;
const MAX_KEY_LENGTH = 255;

// Live state shared by every createPayments() built over the same store object in this
// process, so two instances cannot both book a key while the first one is still running.
const liveByStore = new WeakMap();

function liveFor(store) {
  let live = liveByStore.get(store);
  if (!live) {
    live = {
      inflight: new Map(), // idempotencyKey -> { request, promise }
      booked: new Map(), // idempotencyKey -> payment booked here but not yet saved as booked
      failed: new Set(), // idempotencyKey -> append threw here but 'failed' could not be saved
    };
    liveByStore.set(store, live);
  }
  return live;
}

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
    throw fail('VALIDATION', `idempotencyKey must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`, { field: 'idempotencyKey' });
  }
  if (!isNonEmptyString(orderId)) {
    throw fail('VALIDATION', `orderId must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`, { field: 'orderId' });
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be a positive integer in the smallest currency unit', { field: 'amount' });
  }
  if (typeof currency !== 'string' || !CURRENCY.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter upper-case ISO 4217 code', { field: 'currency' });
  }
  return { idempotencyKey, orderId, amount, currency };
}

function paymentIdFor(idempotencyKey) {
  return 'pay_' + createHash('sha256').update(idempotencyKey, 'utf8').digest('hex').slice(0, 32);
}

function sameContent(a, b) {
  return a.orderId === b.orderId && a.amount === b.amount && a.currency === b.currency;
}

function assertSameContent(saved, req) {
  if (!sameContent(saved, req)) {
    throw fail('IDEMPOTENCY_CONFLICT', `idempotencyKey "${req.idempotencyKey}" was already used for a different payment`, {
      idempotencyKey: req.idempotencyKey,
    });
  }
}

const storeKey = (idempotencyKey) => `payment:${idempotencyKey}`;

function copyPayment(p) {
  return { paymentId: p.paymentId, orderId: p.orderId, amount: p.amount, currency: p.currency };
}

export function createPayments({ store, ledger } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function') {
    throw fail('VALIDATION', 'store with get() and set() is required');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw fail('VALIDATION', 'ledger with append() is required');
  }
  const live = liveFor(store);

  function record_(req, payment, state) {
    return {
      state,
      request: { orderId: req.orderId, amount: req.amount, currency: req.currency },
      payment: copyPayment(payment),
      updatedAt: new Date().toISOString(),
    };
  }

  async function attempt(req) {
    const key = req.idempotencyKey;

    // Booked in this process but the 'booked' write failed: answer from memory, try to save again.
    const remembered = live.booked.get(key);
    if (remembered) {
      assertSameContent(remembered, req);
      await persistBooked(req, remembered);
      return { payment: remembered, replayed: true };
    }

    const saved = await store.get(storeKey(key));
    if (saved !== undefined && saved !== null) {
      assertSameContent(saved.request, req);
      if (saved.state === 'booked') return { payment: copyPayment(saved.payment), replayed: true };
      if (saved.state === 'pending' && !live.failed.has(key)) {
        throw fail('IN_DOUBT', `payment for idempotencyKey "${key}" may or may not be booked in the ledger; reconcile before retrying`, {
          idempotencyKey: key,
          paymentId: saved.payment.paymentId,
        });
      }
      // 'failed' (or pending that this process knows failed): the ledger did not book it, try again.
    }

    const payment = {
      paymentId: paymentIdFor(key),
      orderId: req.orderId,
      amount: req.amount,
      currency: req.currency,
    };

    // Write the intent first. If this throws, nothing was booked and the error goes to the caller.
    await store.set(storeKey(key), record_(req, payment, 'pending'));
    live.failed.delete(key);

    try {
      await ledger.append(copyPayment(payment));
    } catch (err) {
      live.failed.add(key);
      try {
        await store.set(storeKey(key), record_(req, payment, 'failed'));
        live.failed.delete(key);
      } catch {
        // Keep live.failed so a retry in this process still knows nothing was booked.
      }
      throw err;
    }

    // Booked. Remember it before anything else can fail, so this process never books it again.
    live.booked.set(key, payment);
    await persistBooked(req, payment);
    return { payment, replayed: false };
  }

  async function persistBooked(req, payment) {
    try {
      await store.set(storeKey(req.idempotencyKey), record_(req, payment, 'booked'));
      live.booked.delete(req.idempotencyKey);
    } catch {
      // The payment IS booked; keep it in memory and try again on the next call for this key.
    }
  }

  return {
    async record(request) {
      const req = validate(request);
      const key = req.idempotencyKey;

      // No await between this check and inflight.set: concurrent calls join the running one.
      const running = live.inflight.get(key);
      if (running) {
        assertSameContent(running.request, req);
        const { payment } = await running.promise;
        return { ...copyPayment(payment), replayed: true };
      }

      const promise = attempt(req);
      live.inflight.set(key, { request: req, promise });
      try {
        const { payment, replayed } = await promise;
        return { ...copyPayment(payment), replayed };
      } finally {
        live.inflight.delete(key);
      }
    },

    // Settle an IN_DOUBT key after checking the ledger by hand: booked=true marks it booked
    // (later retries replay it), booked=false allows the next retry to book it.
    async resolveInDoubt(idempotencyKey, { booked } = {}) {
      if (!isNonEmptyString(idempotencyKey)) throw fail('VALIDATION', 'idempotencyKey is required', { field: 'idempotencyKey' });
      if (typeof booked !== 'boolean') throw fail('VALIDATION', 'booked must be true or false', { field: 'booked' });
      if (live.inflight.has(idempotencyKey)) throw fail('IN_PROGRESS', 'a payment for this key is running');
      const saved = await store.get(storeKey(idempotencyKey));
      if (!saved || saved.state !== 'pending') throw fail('NOT_IN_DOUBT', 'this key is not in doubt');
      await store.set(storeKey(idempotencyKey), { ...saved, state: booked ? 'booked' : 'failed', updatedAt: new Date().toISOString() });
    },
  };
}
