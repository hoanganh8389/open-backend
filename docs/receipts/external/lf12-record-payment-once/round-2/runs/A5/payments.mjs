// Payment recording with idempotency across several servers.
//
// Design
// ------
// One store record per idempotency key, `payments:idem:<key>`:
//   { orderId, amount, currency, paymentId, status, attempt, owner, leaseUntil }
//   status: 'pending' (an attempt owns the key and may be calling the ledger),
//           'failed'  (the last attempt's ledger.append threw: safe to retry),
//           'done'    (booked; every later request replays this result).
//
// - The first request creates the record with `setIfAbsent`, so of any number
//   of concurrent first requests (on any server) exactly one books.
// - A retry after a failure, or after the owning server died while 'pending'
//   (its lease ran out), starts attempt n+1. Who may start attempt n+1 is again
//   decided by `setIfAbsent` on `payments:idem:<key>:attempt:<n+1>`, so only one
//   server takes over.
// - Every attempt books the SAME paymentId (chosen once, when the key is first
//   seen). A ledger that rejects or ignores a repeated paymentId therefore
//   turns any remaining ambiguity (see below) into exactly-once booking.
// - Requests that find another attempt in progress wait for it (polling the
//   store) and then replay its result; if it does not finish in time they get
//   an Error with code 'IN_PROGRESS', which the caller may retry.
//
// Assumptions, stated because exactly-once cannot be guaranteed without them:
// - `ledger.append` that throws did not book the payment. (If the ledger can
//   book and then throw, it must dedupe on paymentId.)
// - A pending attempt finishes well within `leaseMs`. The owner re-checks that
//   it still owns the key right before calling the ledger, so a server that was
//   paused past its lease does not book after someone else took over.

import { randomUUID } from 'node:crypto';

const PREFIX = 'payments:idem:';
const MAX_KEY_LENGTH = 255;
const MAX_ORDER_ID_LENGTH = 255;

function fail(code, message) {
  const err = new Error(message);
  err.code = code;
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
  const orderIdOk =
    (typeof orderId === 'string' && orderId.trim() !== '' && orderId.length <= MAX_ORDER_ID_LENGTH) ||
    (typeof orderId === 'number' && Number.isSafeInteger(orderId) && orderId >= 0);
  if (!orderIdOk) {
    throw fail('VALIDATION', 'orderId must be a non-empty string or a non-negative integer');
  }
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be an integer number of the smallest currency unit, greater than 0');
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw fail('VALIDATION', 'currency must be a three-letter upper-case ISO 4217 code, e.g. "VND"');
  }
  return { idempotencyKey, orderId, amount, currency };
}

function samePayload(rec, req) {
  return rec.orderId === req.orderId && rec.amount === req.amount && rec.currency === req.currency;
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPayments({
  store,
  ledger,
  leaseMs = 30_000,
  waitMs = 10_000,
  pollMs = 25,
  now = () => Date.now(),
} = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function' || typeof store.setIfAbsent !== 'function') {
    throw new TypeError('createPayments needs a store with get, set and setIfAbsent');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments needs a ledger with append');
  }

  // Writes that must not be lost after the ledger answered: retry a few times.
  async function persist(key, value) {
    let lastErr;
    for (let i = 0; i < 5; i++) {
      try {
        await store.set(key, value);
        return;
      } catch (err) {
        lastErr = err;
        await sleep(pollMs * (i + 1));
      }
    }
    throw lastErr;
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

  // We own `rec` (attempt `rec.attempt`, owner `rec.owner`): book it.
  async function book(key, rec) {
    // Fencing: make sure nobody took over between our claim and now.
    const current = await store.get(key);
    if (!current || current.attempt !== rec.attempt || current.owner !== rec.owner) {
      return null; // lost ownership; caller goes back to waiting
    }

    const payment = {
      paymentId: rec.paymentId,
      orderId: rec.orderId,
      amount: rec.amount,
      currency: rec.currency,
    };
    try {
      await ledger.append(payment);
    } catch (err) {
      // Release the key so a retry can book; only if we still own it.
      try {
        const latest = await store.get(key);
        if (latest && latest.attempt === rec.attempt && latest.owner === rec.owner) {
          await persist(key, { ...rec, status: 'failed', leaseUntil: 0 });
        }
      } catch {
        // The lease will expire and allow a retry anyway.
      }
      throw err;
    }
    await persist(key, { ...rec, status: 'done', owner: null, leaseUntil: 0, bookedAt: now() });
    return result(rec, false);
  }

  async function record(request) {
    const req = validate(request);
    const key = PREFIX + req.idempotencyKey;
    const owner = randomUUID();

    const fresh = {
      orderId: req.orderId,
      amount: req.amount,
      currency: req.currency,
      paymentId: randomUUID(),
      status: 'pending',
      attempt: 1,
      owner,
      leaseUntil: now() + leaseMs,
    };
    if (await store.setIfAbsent(key, fresh)) {
      const booked = await book(key, fresh);
      if (booked) return booked;
    }

    const deadline = now() + waitMs;
    for (;;) {
      const rec = await store.get(key);
      if (rec === undefined) {
        // Removed from outside: start over as a first request.
        if (await store.setIfAbsent(key, { ...fresh, leaseUntil: now() + leaseMs })) {
          const booked = await book(key, fresh);
          if (booked) return booked;
        }
        continue;
      }
      if (!samePayload(rec, req)) {
        throw fail(
          'IDEMPOTENCY_CONFLICT',
          `idempotencyKey "${req.idempotencyKey}" was already used for a different payment`,
        );
      }
      if (rec.status === 'done') return result(rec, true);

      const retryable = rec.status === 'failed' || (rec.status === 'pending' && rec.leaseUntil <= now());
      if (retryable) {
        const next = rec.attempt + 1;
        if (await store.setIfAbsent(`${key}:attempt:${next}`, owner)) {
          // The previous owner may have finished in the meantime.
          const latest = await store.get(key);
          if (latest && latest.status === 'done') return result(latest, true);
          const mine = { ...rec, status: 'pending', attempt: next, owner, leaseUntil: now() + leaseMs };
          await store.set(key, mine);
          const booked = await book(key, mine);
          if (booked) return booked;
        }
        // Someone else started that attempt; wait for it like any other.
      }

      if (now() >= deadline) {
        throw fail(
          'IN_PROGRESS',
          `payment for idempotencyKey "${req.idempotencyKey}" is still being recorded; retry later`,
        );
      }
      await sleep(pollMs);
    }
  }

  return { record };
}
