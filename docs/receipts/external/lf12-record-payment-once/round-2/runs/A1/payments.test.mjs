import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// Shared in-memory store. Every call yields to the event loop so concurrent
// requests really interleave. `hooks.beforeSetIfAbsent(key)` may return a
// promise to pause a call (used to simulate a server that stalls or stops).
function memoryStore() {
  const data = new Map();
  const hooks = {};
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    data,
    hooks,
    async get(key) { await tick(); return clone(data.get(key)); },
    async set(key, value) { await tick(); data.set(key, clone(value)); },
    async setIfAbsent(key, value) {
      await tick();
      if (hooks.beforeSetIfAbsent) await hooks.beforeSetIfAbsent(key);
      if (data.has(key)) return false;
      data.set(key, clone(value));
      return true;
    },
    async delete(key) { await tick(); data.delete(key); },
  };
}

function fakeLedger() {
  const booked = [];
  const ledger = {
    booked,
    failNext: 0,
    delayMs: 0,
    hang: false,
    calls: 0,
    async append(payment) {
      ledger.calls += 1;
      if (ledger.hang) return new Promise(() => {}); // server dies mid-call
      if (ledger.delayMs) await new Promise((r) => setTimeout(r, ledger.delayMs));
      if (ledger.failNext > 0) {
        ledger.failNext -= 1;
        throw new Error('ledger unavailable');
      }
      booked.push({ ...payment });
    },
  };
  return ledger;
}

// Fake clock: sleeping advances time instantly, so lease expiry is testable.
function fakeClock() {
  const clock = { t: 1_000_000 };
  clock.now = () => clock.t;
  clock.sleep = async (ms) => { clock.t += ms; await new Promise((r) => setImmediate(r)); };
  return clock;
}

function twoServers(opts = {}) {
  const store = memoryStore();
  const ledger = fakeLedger();
  const a = createPayments({ store, ledger, ...opts });
  const b = createPayments({ store, ledger, ...opts });
  return { store, ledger, a, b };
}

const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'order-1', amount: 150000, currency: 'VND', ...over });

test('books a payment and returns it', async () => {
  const { ledger, a } = twoServers();
  const result = await a.record(req());
  assert.equal(result.replayed, false);
  assert.equal(result.orderId, 'order-1');
  assert.equal(result.amount, 150000);
  assert.equal(result.currency, 'VND');
  assert.equal(typeof result.paymentId, 'string');
  assert.deepEqual(ledger.booked, [{ paymentId: result.paymentId, orderId: 'order-1', amount: 150000, currency: 'VND' }]);
});

test('a retry on the other server replays without booking again', async () => {
  const { ledger, a, b } = twoServers();
  const first = await a.record(req());
  const again = await b.record(req());
  assert.deepEqual(again, { ...first, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('different idempotency keys book separate payments', async () => {
  const { ledger, a, b } = twoServers();
  const x = await a.record(req({ idempotencyKey: 'a/b' }));
  const y = await b.record(req({ idempotencyKey: 'a%2Fb' }));
  assert.notEqual(x.paymentId, y.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('many concurrent duplicates on both servers book exactly once', async () => {
  const { ledger, a, b } = twoServers({ pollMs: 1 });
  ledger.delayMs = 20;
  const results = await Promise.all(Array.from({ length: 30 }, (_, i) => (i % 2 ? a : b).record(req())));
  assert.equal(ledger.booked.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results[0].paymentId, ledger.booked[0].paymentId);
});

test('after a ledger failure a retry books it once, with the same paymentId', async () => {
  const { ledger, a, b } = twoServers();
  ledger.failNext = 1;
  await assert.rejects(a.record(req()), (err) => err.code === 'LEDGER_FAILED' && err.retryable === true);
  assert.equal(ledger.booked.length, 0);
  const retry = await b.record(req());
  assert.equal(retry.replayed, false);
  const again = await a.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, retry.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('concurrent duplicates while the ledger fails end with one booking', async () => {
  const { ledger, a, b } = twoServers({ pollMs: 1 });
  ledger.failNext = 2;
  ledger.delayMs = 5;
  const settled = await Promise.allSettled(Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).record(req())));
  for (const s of settled) {
    if (s.status === 'rejected') assert.equal(s.reason.code, 'LEDGER_FAILED');
  }
  const final = await a.record(req());
  assert.equal(ledger.booked.length, 1);
  assert.equal(final.paymentId, ledger.booked[0].paymentId);
});

test('after a server restart the retry replays the stored result', async () => {
  const { store, ledger, a } = twoServers();
  const first = await a.record(req());
  const restarted = createPayments({ store, ledger });
  assert.deepEqual(await restarted.record(req()), { ...first, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('a server that stopped before reaching the ledger is taken over after the claim timeout', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const clock = fakeClock();
  const opts = { claimTimeoutMs: 1000, waitTimeoutMs: 5000, pollMs: 100, now: clock.now, sleep: clock.sleep };
  const a = createPayments({ store, ledger, ...opts });
  const b = createPayments({ store, ledger, ...opts });

  // Server A claims attempt 1, then stalls just before the ledger gate.
  let release;
  const stalled = new Promise((r) => { release = r; });
  let aStalled = false;
  store.hooks.beforeSetIfAbsent = (key) => {
    if (key.endsWith('/att/1/gate') && !aStalled) { aStalled = true; return stalled; }
    return undefined;
  };
  const slowA = a.record(req());
  while (!aStalled) await new Promise((r) => setImmediate(r));

  // B arrives while A is silent; time moves on only through B's waiting.
  const viaB = await b.record(req());
  assert.equal(viaB.replayed, false);
  assert.equal(ledger.booked.length, 1);

  // A wakes up: its gate is already closed, so it must not book again.
  release();
  const viaA = await slowA;
  assert.equal(viaA.replayed, true);
  assert.equal(viaA.paymentId, viaB.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('a retry while the first request is still running waits for it', async () => {
  const { ledger, a, b } = twoServers({ pollMs: 1 });
  ledger.delayMs = 30;
  const first = a.record(req());
  await new Promise((r) => setTimeout(r, 5));
  const second = await b.record(req());
  assert.equal(second.replayed, true);
  assert.equal((await first).replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('a waiting retry gives up with IN_PROGRESS, then IN_DOUBT; an operator resolves it', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const clock = fakeClock();
  const opts = { waitTimeoutMs: 500, inDoubtAfterMs: 2000, pollMs: 100, now: clock.now, sleep: clock.sleep };
  const a = createPayments({ store, ledger, ...opts });
  const b = createPayments({ store, ledger, ...opts });

  ledger.hang = true; // A dies inside the ledger call: booked or not is unknown
  a.record(req());
  while (ledger.calls === 0) await new Promise((r) => setImmediate(r));
  ledger.hang = false;

  await assert.rejects(b.record(req()), (err) => err.code === 'IN_PROGRESS' && err.retryable === true);
  clock.t += 2000;
  await assert.rejects(b.record(req()), (err) => err.code === 'IN_DOUBT' && typeof err.paymentId === 'string');
  assert.equal(ledger.calls, 1, 'an unfinished ledger call is never repeated automatically');

  // Operator checked the ledger: it was not booked. The next retry books it.
  assert.deepEqual(await b.resolveInDoubt('k-1', { booked: false }), { status: 'retryable' });
  const booked = await b.record(req());
  assert.equal(booked.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('resolveInDoubt with booked: true makes retries replay without booking', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const clock = fakeClock();
  const opts = { waitTimeoutMs: 100, inDoubtAfterMs: 100, pollMs: 50, now: clock.now, sleep: clock.sleep };
  const a = createPayments({ store, ledger, ...opts });
  ledger.hang = true;
  a.record(req());
  while (ledger.calls === 0) await new Promise((r) => setImmediate(r));
  ledger.hang = false;
  clock.t += 100;
  const b = createPayments({ store, ledger, ...opts });
  await assert.rejects(b.record(req()), { code: 'IN_DOUBT' });
  await b.resolveInDoubt('k-1', { booked: true });
  const r = await b.record(req());
  assert.equal(r.replayed, true);
  assert.equal(ledger.calls, 1);
});

test('reusing a key for a different payment is refused', async () => {
  const { ledger, a, b } = twoServers();
  await a.record(req());
  for (const change of [{ amount: 1 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(b.record(req(change)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.booked.length, 1);
});

test('invalid input is refused with code VALIDATION and books nothing', async () => {
  const { ledger, a } = twoServers();
  const bad = [
    undefined, null, 'x', [],
    req({ idempotencyKey: undefined }), req({ idempotencyKey: '' }), req({ idempotencyKey: '  ' }),
    req({ idempotencyKey: 'x'.repeat(256) }), req({ idempotencyKey: 7 }),
    req({ orderId: '' }), req({ orderId: null }),
    req({ amount: 0 }), req({ amount: -5 }), req({ amount: 1.5 }), req({ amount: '100' }),
    req({ amount: NaN }), req({ amount: Infinity }), req({ amount: 2 ** 53 }),
    req({ currency: 'vnd' }), req({ currency: 'VN' }), req({ currency: undefined }),
  ];
  for (const input of bad) {
    await assert.rejects(a.record(input), (err) => err instanceof Error && err.code === 'VALIDATION',
      `expected VALIDATION for ${JSON.stringify(input)}`);
  }
  assert.equal(ledger.calls, 0);
});
