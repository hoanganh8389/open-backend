// Payment recording with idempotency keys, safe across several servers that
// share one `store` and one `ledger`.
//
// How "booked exactly once" is kept
// ---------------------------------
// Everything that decides who may call `ledger.append` goes through
// `store.setIfAbsent`, the only atomic operation the store offers. For one
// idempotency key K the store holds:
//
//   <K>/intent        first request seen for K plus the paymentId, written once.
//                     A later request with the same key but other data is
//                     refused (IDEMPOTENCY_CONFLICT). The paymentId stays the
//                     same over every attempt.
//   <K>/att/<n>       attempt n has an owner (claimed with setIfAbsent).
//   <K>/att/<n>/gate  the point of no return, written once with setIfAbsent:
//                       { kind: 'append' }    the owner is about to call the
//                                             ledger; or
//                       { kind: 'abandoned' } someone else closed an attempt
//                                             whose owner went silent before
//                                             reaching the ledger.
//                     Exactly one of the two wins, so a slow owner and a
//                     takeover can never both reach the ledger.
//   <K>/att/<n>/failed  the ledger threw for attempt n; a new attempt may run.
//   <K>/done          the booked payment. Every later request replays it.
//
// Assumptions (documented, not checkable from here):
//   * When `ledger.append` throws, the payment was NOT booked. Otherwise no
//     retry could ever be safe.
//   * The servers' clocks agree to well within `claimTimeoutMs`.
//
// The one case nobody can decide without asking the ledger: a server stopped
// after it passed the 'append' gate and before it wrote `done`. The payment
// may or may not be in the ledger. Rather than risk booking twice, requests
// for that key fail with code 'IN_DOUBT' once the gate is older than
// `inDoubtAfterMs`; an operator checks the ledger and calls
// `resolveInDoubt(idempotencyKey, { booked })`.

import { randomUUID } from 'node:crypto';

const PREFIX = 'payments/v1/';
const MAX_TEXT = 255;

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
  const text = (name, value) => {
    if (typeof value !== 'string' || value.trim() === '' || value.length > MAX_TEXT) {
      throw fail('VALIDATION', `${name} must be a non-empty string of at most ${MAX_TEXT} characters`, { field: name });
    }
  };
  text('idempotencyKey', idempotencyKey);
  text('orderId', orderId);
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount <= 0) {
    throw fail('VALIDATION', 'amount must be an integer number of the smallest currency unit, greater than 0', { field: 'amount' });
  }
  if (typeof currency !== 'string' || !/^[A-Z]{3}$/.test(currency)) {
    throw fail('VALIDATION', 'currency must be a three-letter ISO 4217 code in upper case, e.g. "VND"', { field: 'currency' });
  }
  return { idempotencyKey, orderId, amount, currency };
}

function paymentOf(record) {
  return {
    paymentId: record.paymentId,
    orderId: record.orderId,
    amount: record.amount,
    currency: record.currency,
  };
}

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function createPayments({
  store,
  ledger,
  // How long an attempt may stay claimed without reaching the ledger gate
  // before another request may close it and start a new attempt.
  claimTimeoutMs = 10_000,
  // How long a ledger call may stay unfinished before the key is reported
  // IN_DOUBT instead of "still in progress".
  inDoubtAfterMs = 120_000,
  // How long a duplicate request waits for a running attempt to finish.
  waitTimeoutMs = 15_000,
  pollMs = 50,
  now = Date.now,
  sleep = defaultSleep,
} = {}) {
  if (!store || typeof store.get !== 'function' || typeof store.set !== 'function'
    || typeof store.setIfAbsent !== 'function' || typeof store.delete !== 'function') {
    throw new TypeError('createPayments: store must provide get, set, setIfAbsent and delete');
  }
  if (!ledger || typeof ledger.append !== 'function') {
    throw new TypeError('createPayments: ledger must provide append');
  }

  const instanceId = randomUUID();
  const base = (idempotencyKey) => PREFIX + encodeURIComponent(idempotencyKey);
  const keys = (b) => ({
    intent: `${b}/intent`,
    done: `${b}/done`,
    attempt: (n) => `${b}/att/${n}`,
    gate: (n) => `${b}/att/${n}/gate`,
    failed: (n) => `${b}/att/${n}/failed`,
  });

  async function loadIntent(k, req) {
    const candidate = { orderId: req.orderId, amount: req.amount, currency: req.currency, paymentId: randomUUID() };
    await store.setIfAbsent(k.intent, candidate);
    const intent = await store.get(k.intent);
    if (!intent) throw fail('STORE', 'payment intent could not be saved');
    if (intent.orderId !== req.orderId || intent.amount !== req.amount || intent.currency !== req.currency) {
      throw fail('IDEMPOTENCY_CONFLICT',
        'this idempotencyKey was already used for a different payment (orderId, amount or currency differ)');
    }
    return intent;
  }

  // Highest attempt number that has been claimed, 0 when none.
  async function latestAttempt(k) {
    let n = 0;
    let attempt;
    for (;;) {
      const next = await store.get(k.attempt(n + 1));
      if (next === undefined) return { n, attempt };
      n += 1;
      attempt = next;
    }
  }

  async function saveDone(k, payment) {
    let lastErr;
    for (let i = 0; i < 3; i += 1) {
      try {
        await store.set(k.done, payment);
        return;
      } catch (err) {
        lastErr = err;
      }
    }
    // Booked in the ledger, but the store would not remember it. Retries will
    // end in IN_DOUBT until an operator resolves the key; say so now.
    throw fail('IN_DOUBT', 'payment was booked but could not be recorded as done; resolve it with resolveInDoubt',
      { paymentId: payment.paymentId, cause: lastErr });
  }

  // Returns the result, or null when another request closed this attempt first.
  async function runAttempt(k, n, intent, req) {
    const passed = await store.setIfAbsent(k.gate(n), { kind: 'append', at: now(), owner: instanceId });
    if (!passed) return null;
    const payment = { paymentId: intent.paymentId, orderId: req.orderId, amount: req.amount, currency: req.currency };
    try {
      await ledger.append({ ...payment });
    } catch (err) {
      await store.set(k.failed(n), { at: now(), message: String(err?.message ?? err) });
      throw fail('LEDGER_FAILED', `ledger refused the payment: ${err?.message ?? err}`, { retryable: true, cause: err });
    }
    await saveDone(k, payment);
    return { ...payment, replayed: false };
  }

  async function record(request) {
    const req = validate(request);
    const k = keys(base(req.idempotencyKey));
    const intent = await loadIntent(k, req);
    const deadline = now() + waitTimeoutMs;

    for (;;) {
      const done = await store.get(k.done);
      if (done) return { ...paymentOf(done), replayed: true };

      const { n, attempt } = await latestAttempt(k);
      const gate = n > 0 ? await store.get(k.gate(n)) : undefined;
      const failed = n > 0 ? await store.get(k.failed(n)) : undefined;
      const closed = n === 0 || gate?.kind === 'abandoned' || failed !== undefined;

      if (closed) {
        const claimed = await store.setIfAbsent(k.attempt(n + 1), { owner: instanceId, at: now() });
        if (claimed) {
          const result = await runAttempt(k, n + 1, intent, req);
          if (result) return result;
        }
        continue; // someone else claimed or closed it; look again
      }

      if (gate === undefined) {
        // Claimed, but the owner has not reached the ledger. If it has been
        // silent too long (server stopped), close the attempt. The gate is
        // atomic, so a slow owner that wakes up later cannot also append.
        if (now() - attempt.at >= claimTimeoutMs) {
          await store.setIfAbsent(k.gate(n), { kind: 'abandoned', at: now(), by: instanceId });
          continue;
        }
      } else if (now() - gate.at >= inDoubtAfterMs) {
        throw fail('IN_DOUBT',
          'a ledger call for this payment never reported back; check the ledger for this paymentId and call resolveInDoubt',
          { paymentId: intent.paymentId });
      }

      if (now() >= deadline) {
        throw fail('IN_PROGRESS', 'this payment is still being recorded; retry later', { retryable: true });
      }
      await sleep(pollMs);
    }
  }

  // Operator action for a key reported IN_DOUBT, after checking the ledger:
  // booked: true  -> the payment is in the ledger; later requests replay it.
  // booked: false -> it is not; the next request books it.
  async function resolveInDoubt(idempotencyKey, { booked } = {}) {
    if (typeof idempotencyKey !== 'string' || idempotencyKey === '') {
      throw fail('VALIDATION', 'idempotencyKey must be a non-empty string');
    }
    if (typeof booked !== 'boolean') throw fail('VALIDATION', 'booked must be true or false');
    const k = keys(base(idempotencyKey));
    const intent = await store.get(k.intent);
    if (!intent) throw fail('NOT_FOUND', 'no payment for this idempotencyKey');
    if (await store.get(k.done)) return { status: 'done' };
    const { n } = await latestAttempt(k);
    const gate = n > 0 ? await store.get(k.gate(n)) : undefined;
    if (gate?.kind !== 'append' || (await store.get(k.failed(n))) !== undefined) {
      throw fail('NOT_IN_DOUBT', 'this payment is not waiting on an unfinished ledger call');
    }
    if (booked) {
      await store.set(k.done, paymentOf(intent));
      return { status: 'done' };
    }
    await store.set(k.failed(n), { at: now(), message: 'resolved by operator: not booked' });
    return { status: 'retryable' };
  }

  return { record, resolveInDoubt };
}
