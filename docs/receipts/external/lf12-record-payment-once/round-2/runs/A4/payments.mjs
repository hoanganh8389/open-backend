// Payment recording with idempotency keys, safe across several servers that
// share one `store` and one `ledger`.
//
// Guarantee: for one idempotencyKey, ledger.append is called successfully at
// most once, and a retry after a clean failure books it. When the outcome is
// unknown (a server died between claiming the key and recording the result),
// the request is refused with code 'IN_DOUBT' instead of risking a second
// booking; an operator must reconcile it against the ledger.

import { createHash } from 'node:crypto';

const PREFIX = 'payments:idem:';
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
    throw fail('VALIDATION', `idempotencyKey must be a non-empty string of at most ${MAX_KEY_LENGTH} characters`, { field: 'idempotencyKey' });
  }
  if (typeof orderId !== 'string' || orderId.trim() === '') {
    throw fail('VALIDATION', 'orderId must be a non-empty string', { field: 'orderId' });
  }
  if (!Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be an integer number of minor units greater than 0', { field: 'amount' });
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw fail('VALIDATION', 'currency must be a 3-letter uppercase ISO 4217 code', { field: 'currency' });
  }
  return { idempotencyKey, orderId, amount, currency };
}

// Same key always yields the same paymentId, on every server and after a
// restart, so a ledger that deduplicates on paymentId gets extra protection.
function paymentIdFor(idempotencyKey) {
  return 'pay_' + createHash('sha256').update(idempotencyKey).digest('hex').slice(0, 32);
}

const sameRequest = (a, b) =>
  a.orderId === b.orderId && a.amount === b.amount && a.currency === b.currency;

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPayments({
  store,
  ledger,
  waitMs = 10_000, // how long a duplicate waits for the in-flight original
  pollMs = 50,
  staleMs = 5 * 60_000, // a claim older than this is treated as an abandoned attempt
  now = () => Date.now(),
} = {}) {
  for (const m of ['get', 'set', 'setIfAbsent', 'delete']) {
    if (!store || typeof store[m] !== 'function') throw new TypeError(`store.${m} must be a function`);
  }
  if (!ledger || typeof ledger.append !== 'function') throw new TypeError('ledger.append must be a function');

  function fromRecord(record, req, replayed) {
    if (!sameRequest(record.request, req)) {
      throw fail('IDEMPOTENCY_CONFLICT', 'idempotencyKey was already used for a different payment', {
        idempotencyKey: req.idempotencyKey,
      });
    }
    return { ...record.result, replayed };
  }

  async function book(storeKey, req, paymentId) {
    const payment = { paymentId, orderId: req.orderId, amount: req.amount, currency: req.currency };
    try {
      await ledger.append(payment);
    } catch (err) {
      // The ledger refused the booking: release the claim so a retry can book it.
      // If the release itself fails, the claim stays and later retries get
      // IN_DOUBT (safe), and the caller still sees the ledger's error.
      await store.delete(storeKey).catch(() => {});
      throw err;
    }
    const record = { state: 'done', request: req, result: payment, completedAt: now() };
    for (let attempt = 1; ; attempt++) {
      try {
        await store.set(storeKey, record);
        break;
      } catch (err) {
        // The payment is booked; never undo or redo it. If the result cannot be
        // saved, the claim stays and retries get IN_DOUBT, not a second booking.
        if (attempt >= 3) break;
        await delay(pollMs);
      }
    }
    return { ...payment, replayed: false };
  }

  async function record(request) {
    const req = validate(request);
    const storeKey = PREFIX + req.idempotencyKey;
    const paymentId = paymentIdFor(req.idempotencyKey);
    const deadline = now() + waitMs;

    for (;;) {
      const claim = { state: 'pending', request: req, paymentId, claimedAt: now() };
      if (await store.setIfAbsent(storeKey, claim)) {
        return book(storeKey, req, paymentId);
      }

      const existing = await store.get(storeKey);
      if (existing === undefined) continue; // released after a failure: try to claim again

      if (existing.state === 'done') return fromRecord(existing, req, true);

      if (!sameRequest(existing.request, req)) fromRecord(existing, req, true); // throws IDEMPOTENCY_CONFLICT

      if (now() - existing.claimedAt >= staleMs) {
        throw fail('IN_DOUBT', 'an earlier attempt with this idempotencyKey did not finish; reconcile it with the ledger before retrying', {
          idempotencyKey: req.idempotencyKey,
          paymentId: existing.paymentId,
        });
      }
      if (now() >= deadline) {
        throw fail('IN_PROGRESS', 'a payment with this idempotencyKey is still being recorded; retry later', {
          idempotencyKey: req.idempotencyKey,
          retryable: true,
        });
      }
      await delay(pollMs);
    }
  }

  return { record };
}
