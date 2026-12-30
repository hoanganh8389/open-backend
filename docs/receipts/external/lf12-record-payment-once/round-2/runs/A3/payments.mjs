// Payment recording with idempotency keys, safe across several servers that
// share one `store` and one `ledger`.
//
// Exactly-once rule: a payment is only booked by the server that won the
// atomic `store.setIfAbsent` race for the current *attempt* ("generation") of
// an idempotency key, and only after it also won the attempt's `fate` key.
// Every hand-over between servers goes through `setIfAbsent`, so two servers
// can never both decide to book the same payment.
//
// Store keys used for an idempotency key K (K is URI-encoded):
//   pay:K:request    the request body first seen for K (to refuse reuse of K
//                    for a different payment)
//   pay:K:result     the booked payment; once present, every call replays it
//   pay:K:claim:G    attempt G is owned by one server ({ owner, paymentId, at })
//   pay:K:fate:G     'appending' (owner is calling ledger.append) or
//                    'abandoned' (another server took over a dead claim);
//                    whoever writes it first decides
//   pay:K:failed:G   ledger.append threw in attempt G; the next attempt may run

import { randomUUID } from 'node:crypto';

const DEFAULTS = {
  waitMs: 5_000, // how long a duplicate request waits for a running one
  leaseMs: 30_000, // age after which an unfinished claim counts as dead
  pollMs: 20, // first poll interval while waiting (doubles up to 250 ms)
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const MAX_KEY_LENGTH = 255;
const MAX_ORDER_ID_LENGTH = 255;

export function paymentError(code, message, extra = {}) {
  const error = new Error(message);
  error.code = code;
  Object.assign(error, extra);
  return error;
}

function validationError(message) {
  return paymentError('VALIDATION', message);
}

function validate(request) {
  if (request === null || typeof request !== 'object' || Array.isArray(request)) {
    throw validationError('request must be an object');
  }
  const { idempotencyKey, orderId, amount, currency } = request;
  if (typeof idempotencyKey !== 'string' || idempotencyKey.trim() === '') {
    throw validationError('idempotencyKey must be a non-empty string');
  }
  if (idempotencyKey.length > MAX_KEY_LENGTH) {
    throw validationError(`idempotencyKey must be at most ${MAX_KEY_LENGTH} characters`);
  }
  if (typeof orderId !== 'string' || orderId.trim() === '') {
    throw validationError('orderId must be a non-empty string');
  }
  if (orderId.length > MAX_ORDER_ID_LENGTH) {
    throw validationError(`orderId must be at most ${MAX_ORDER_ID_LENGTH} characters`);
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

export function createPayments({ store, ledger, ...options } = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function'
    || typeof store.setIfAbsent !== 'function' || typeof store.delete !== 'function') {
    throw new TypeError('createPayments needs a store with get, set, setIfAbsent and delete');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments needs a ledger with append');
  }
  const { waitMs, leaseMs, pollMs, now, sleep } = { ...DEFAULTS, ...options };
  const instanceId = randomUUID(); // a restarted server is a new owner

  function keys(idempotencyKey) {
    const base = `pay:${encodeURIComponent(idempotencyKey)}`;
    return {
      request: `${base}:request`,
      result: `${base}:result`,
      claim: (g) => `${base}:claim:${g}`,
      fate: (g) => `${base}:fate:${g}`,
      failed: (g) => `${base}:failed:${g}`,
    };
  }

  function replay(result) {
    const { paymentId, orderId, amount, currency } = result;
    return { paymentId, orderId, amount, currency, replayed: true };
  }

  // Saves the booked payment. The ledger already holds it, so a store error
  // here is retried a few times before giving up.
  async function saveResult(k, payment) {
    let lastError;
    for (let i = 0; i < 5; i += 1) {
      try {
        await store.setIfAbsent(k.result, payment);
        return;
      } catch (error) {
        lastError = error;
        await sleep(pollMs * 2 ** i);
      }
    }
    throw paymentError(
      'IN_DOUBT',
      'the payment was booked but its result could not be saved; retrying the request will not book it again',
      { cause: lastError },
    );
  }

  // Runs attempt `g`, which this server has claimed.
  // Returns the response, or null when another server abandoned the attempt
  // before this server started booking (then the caller looks again).
  async function book(k, request, g, paymentId) {
    const won = await store.setIfAbsent(k.fate(g), { state: 'appending', owner: instanceId, at: now() });
    if (!won) return null;

    const payment = {
      paymentId,
      orderId: request.orderId,
      amount: request.amount,
      currency: request.currency,
    };
    try {
      await ledger.append({ ...payment });
    } catch (error) {
      // The ledger refused the booking: let a retry start a fresh attempt.
      // If even this write fails, the attempt stays "appending" and later
      // retries report IN_DOUBT instead of risking a second booking.
      await store.set(k.failed(g), { at: now() }).catch(() => {});
      throw error;
    }
    await saveResult(k, payment);
    return { ...payment, replayed: false };
  }

  async function record(input) {
    const request = validate(input);
    const k = keys(request.idempotencyKey);

    // The first request for a key fixes what the key means.
    const body = { orderId: request.orderId, amount: request.amount, currency: request.currency };
    if (!(await store.setIfAbsent(k.request, body))) {
      const saved = await store.get(k.request);
      if (saved && !sameRequest(saved, body)) {
        throw paymentError(
          'IDEMPOTENCY_CONFLICT',
          'idempotencyKey was already used for a different payment',
        );
      }
    }

    const deadline = now() + waitMs;
    let delay = pollMs;
    let g = 0;
    for (;;) {
      const result = await store.get(k.result);
      if (result) return replay(result);

      const claim = await store.get(k.claim(g));
      if (claim === undefined) {
        const paymentId = randomUUID();
        if (await store.setIfAbsent(k.claim(g), { owner: instanceId, paymentId, at: now() })) {
          const response = await book(k, request, g, paymentId);
          if (response) return response;
          continue; // abandoned under us: look again
        }
        continue; // another server claimed attempt g first: look again
      }

      const fate = await store.get(k.fate(g));
      if (fate?.state === 'abandoned' || (await store.get(k.failed(g))) !== undefined) {
        g += 1; // this attempt is over without a booking
        continue;
      }

      if (fate === undefined && now() - claim.at > leaseMs) {
        // The owner claimed the attempt but never started booking (it
        // crashed or restarted). Take over, unless it starts right now.
        await store.setIfAbsent(k.fate(g), { state: 'abandoned', owner: instanceId, at: now() });
        continue;
      }

      // Attempt g is running on some server (or died while booking).
      if (now() >= deadline) {
        const startedAt = fate?.at ?? claim.at;
        if (fate?.state === 'appending' && now() - startedAt > leaseMs) {
          throw paymentError(
            'IN_DOUBT',
            'a server stopped while booking this payment; it may or may not be in the ledger and must be checked before it is booked again',
            { idempotencyKey: request.idempotencyKey, paymentId: claim.paymentId },
          );
        }
        throw paymentError(
          'IN_PROGRESS',
          'this payment is still being recorded; retry the same request later',
          { idempotencyKey: request.idempotencyKey, retryable: true },
        );
      }
      await sleep(Math.min(delay, Math.max(0, deadline - now())));
      delay = Math.min(delay * 2, 250);
    }
  }

  return { record };
}
