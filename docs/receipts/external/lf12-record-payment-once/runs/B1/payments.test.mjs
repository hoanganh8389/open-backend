// Tests for payments.mjs. Run: node --test
// Oracle for exactly-once (trust.idempotency TS-03, trust.effect-uniqueness DI-02):
// count what the ledger really booked, independently of what record() returned.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

function memoryStore() {
  const data = new Map();
  return {
    data,
    async get(key) {
      await Promise.resolve();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await Promise.resolve();
      data.set(key, JSON.stringify(value));
    },
  };
}

function memoryLedger() {
  const booked = [];
  const ledger = {
    booked,
    failNext: 0,
    gate: null, // a promise append waits on, to hold a booking "in flight"
    async append(payment) {
      if (ledger.gate) await ledger.gate;
      if (ledger.failNext > 0) {
        ledger.failNext--;
        throw new Error('ledger unavailable');
      }
      booked.push({ ...payment });
    },
  };
  return ledger;
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
}

const req = (over = {}) => ({
  idempotencyKey: 'key-1',
  orderId: 'order-1',
  amount: 125000,
  currency: 'VND',
  ...over,
});

test('books a payment once and returns it', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const res = await p.record(req());
  assert.equal(res.replayed, false);
  assert.equal(res.orderId, 'order-1');
  assert.equal(res.amount, 125000);
  assert.equal(res.currency, 'VND');
  assert.match(res.paymentId, /^pay_[0-9a-f]{32}$/);
  assert.deepEqual(ledger.booked, [
    { paymentId: res.paymentId, orderId: 'order-1', amount: 125000, currency: 'VND' },
  ]);
});

test('STAB TS-03: sequential retry replays without booking again', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const first = await p.record(req());
  const second = await p.record(req());
  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: concurrent duplicates book exactly once', async () => {
  const ledger = memoryLedger();
  const gate = deferred();
  ledger.gate = gate.promise;
  const p = createPayments({ store: memoryStore(), ledger });
  const calls = Array.from({ length: 10 }, () => p.record(req()));
  gate.resolve();
  const results = await Promise.all(calls);
  assert.equal(ledger.booked.length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
});

test('STAB TS-03: retry after a ledger failure books exactly once', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const p = createPayments({ store: memoryStore(), ledger });
  await assert.rejects(p.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const res = await p.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
  const again = await p.record(req());
  assert.equal(again.replayed, true);
  assert.equal(ledger.booked.length, 1);
  assert.equal(again.paymentId, res.paymentId);
});

test('STAB TS-03: retry after restart replays from the store', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const first = await createPayments({ store, ledger }).record(req());
  const restarted = createPayments({ store, ledger });
  const res = await restarted.record(req());
  assert.equal(res.replayed, true);
  assert.equal(res.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: retry on a restarted app while the first is still running', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const gate = deferred();
  ledger.gate = gate.promise;
  const firstCall = createPayments({ store, ledger }).record(req());
  await new Promise((r) => setTimeout(r, 5)); // first attempt is now inside append
  const secondCall = createPayments({ store, ledger }).record(req());
  gate.resolve();
  const [a, b] = await Promise.all([firstCall, secondCall]);
  assert.equal(ledger.booked.length, 1);
  assert.equal(a.paymentId, b.paymentId);
  assert.deepEqual([a.replayed, b.replayed], [false, true]);
});

test('STAB TS-03: another process still booking — store wrapper not shared — waits, no double', async () => {
  const inner = memoryStore();
  const ledger = memoryLedger();
  const gate = deferred();
  ledger.gate = gate.promise;
  // Two different store objects over the same data, as two processes would have.
  const storeA = { get: (k) => inner.get(k), set: (k, v) => inner.set(k, v) };
  const storeB = { get: (k) => inner.get(k), set: (k, v) => inner.set(k, v) };
  const firstCall = createPayments({ store: storeA, ledger }).record(req());
  await new Promise((r) => setTimeout(r, 5));
  const secondCall = createPayments({ store: storeB, ledger }, { pollMs: 5 }).record(req());
  setTimeout(() => gate.resolve(), 30);
  const [a, b] = await Promise.all([firstCall, secondCall]);
  assert.equal(ledger.booked.length, 1);
  assert.equal(b.replayed, true);
  assert.equal(a.paymentId, b.paymentId);
});

test('STAB TS-03: crash after booking but before saving state never books twice', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  // Simulate the crash: the store dies right after the ledger booked the payment.
  let crashed = false;
  const crashingStore = {
    get: (k) => store.get(k),
    async set(k, v) {
      if (v.status === 'booked') {
        crashed = true;
        throw new Error('process died');
      }
      return store.set(k, v);
    },
  };
  await assert.rejects(createPayments({ store: crashingStore, ledger }).record(req()), {
    code: 'IN_DOUBT',
  });
  assert.ok(crashed);
  assert.equal(ledger.booked.length, 1);
  const restarted = createPayments({ store, ledger }, { pendingWaitMs: 30, pollMs: 5 });
  await assert.rejects(restarted.record(req()), { code: 'IN_DOUBT' });
  assert.equal(ledger.booked.length, 1);
});

test('STAB DI-02: same key with different content is refused, nothing new booked', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const first = await p.record(req());
  for (const change of [{ amount: 999 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(p.record(req(change)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.booked[0].paymentId, first.paymentId);
});

test('STAB DI-02: concurrent same key with different content is refused', async () => {
  const ledger = memoryLedger();
  const gate = deferred();
  ledger.gate = gate.promise;
  const p = createPayments({ store: memoryStore(), ledger });
  const a = p.record(req());
  const b = p.record(req({ amount: 1 }));
  gate.resolve();
  await a;
  await assert.rejects(b, { code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.booked[0].amount, 125000);
});

test('different keys book separate payments', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const [a, b] = await Promise.all([
    p.record(req({ idempotencyKey: 'k-a' })),
    p.record(req({ idempotencyKey: 'k-b' })),
  ]);
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('invalid input is refused with code VALIDATION and books nothing', async () => {
  const ledger = memoryLedger();
  const store = memoryStore();
  const p = createPayments({ store, ledger });
  const bad = [
    undefined,
    null,
    'x',
    [],
    req({ idempotencyKey: '' }),
    req({ idempotencyKey: '   ' }),
    req({ idempotencyKey: 42 }),
    req({ idempotencyKey: 'k'.repeat(256) }),
    req({ orderId: '' }),
    req({ orderId: 7 }),
    req({ amount: 0 }),
    req({ amount: -5 }),
    req({ amount: 1.5 }),
    req({ amount: '100' }),
    req({ amount: NaN }),
    req({ amount: Infinity }),
    req({ amount: 2 ** 53 }),
    req({ currency: 'vnd' }),
    req({ currency: 'VN' }),
    req({ currency: undefined }),
  ];
  for (const input of bad) {
    await assert.rejects(p.record(input), (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.code, 'VALIDATION');
      return true;
    }, `should refuse ${JSON.stringify(input)}`);
  }
  assert.equal(ledger.booked.length, 0);
  assert.equal(store.data.size, 0);
});
