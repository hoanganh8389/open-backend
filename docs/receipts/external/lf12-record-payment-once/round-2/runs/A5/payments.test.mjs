import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// Shared async store: every call yields, values are copied like a real store.
function memoryStore() {
  const data = new Map();
  const tick = () => new Promise((resolve) => setImmediate(resolve));
  const copy = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  return {
    data,
    async get(key) {
      await tick();
      return copy(data.get(key));
    },
    async set(key, value) {
      await tick();
      data.set(key, copy(value));
    },
    async setIfAbsent(key, value) {
      await tick();
      if (data.has(key)) return false;
      data.set(key, copy(value));
      return true;
    },
    async delete(key) {
      await tick();
      data.delete(key);
    },
  };
}

// Ledger that records booked payments; `plan` decides per call what happens.
function memoryLedger(plan = () => 'ok') {
  const booked = [];
  let calls = 0;
  return {
    booked,
    get calls() {
      return calls;
    },
    async append(payment) {
      const n = ++calls;
      const action = await plan(n, payment);
      if (action === 'throw') throw new Error('ledger unavailable');
      if (action === 'hang') return new Promise(() => {}); // server died mid-call
      booked.push({ ...payment });
    },
  };
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'order-1', amount: 150000, currency: 'VND', ...over });

test('books a payment and returns it', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(typeof res.paymentId, 'string');
  assert.deepEqual(
    { orderId: res.orderId, amount: res.amount, currency: res.currency },
    { orderId: 'order-1', amount: 150000, currency: 'VND' },
  );
  assert.deepEqual(ledger.booked, [{ paymentId: res.paymentId, orderId: 'order-1', amount: 150000, currency: 'VND' }]);
});

test('a repeated request replays the first result and books nothing', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const first = await payments.record(req());
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('different idempotency keys are different payments', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const a = await payments.record(req({ idempotencyKey: 'a' }));
  const b = await payments.record(req({ idempotencyKey: 'b' }));
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('concurrent duplicates on two servers book exactly once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger(async () => {
    await sleep(20);
    return 'ok';
  });
  const s1 = createPayments({ store, ledger, pollMs: 5 });
  const s2 = createPayments({ store, ledger, pollMs: 5 });
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => (i % 2 ? s1 : s2).record(req())),
  );
  assert.equal(ledger.booked.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results[0].paymentId, ledger.booked[0].paymentId);
});

test('many keys at once on two servers: one booking per key', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const servers = [createPayments({ store, ledger, pollMs: 2 }), createPayments({ store, ledger, pollMs: 2 })];
  const calls = [];
  for (let k = 0; k < 20; k++) {
    for (let r = 0; r < 4; r++) calls.push(servers[(k + r) % 2].record(req({ idempotencyKey: `key-${k}` })));
  }
  await Promise.all(calls);
  assert.equal(ledger.booked.length, 20);
  assert.equal(new Set(ledger.booked.map((p) => p.paymentId)).size, 20);
});

test('a ledger failure is reported and a retry books the same payment once', async () => {
  const ledger = memoryLedger((n) => (n === 1 ? 'throw' : 'ok'));
  const store = memoryStore();
  const s1 = createPayments({ store, ledger });
  const s2 = createPayments({ store, ledger });
  await assert.rejects(s1.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const retry = await s2.record(req());
  assert.equal(retry.replayed, false);
  assert.equal(ledger.booked.length, 1);
  const again = await s1.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, retry.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('a duplicate waiting on an attempt that fails retries and books once', async () => {
  const ledger = memoryLedger(async (n) => {
    await sleep(20);
    return n === 1 ? 'throw' : 'ok';
  });
  const store = memoryStore();
  const s1 = createPayments({ store, ledger, pollMs: 5 });
  const s2 = createPayments({ store, ledger, pollMs: 5 });
  const [a, b] = await Promise.allSettled([s1.record(req()), s2.record(req())]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status, 'fulfilled');
  assert.equal(b.value.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('after a server dies mid-payment, a retry on another server books once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger((n) => (n === 1 ? 'hang' : 'ok'));
  const dying = createPayments({ store, ledger, leaseMs: 50 });
  dying.record(req()); // never settles: the server is gone
  await sleep(10);

  const other = createPayments({ store, ledger, leaseMs: 50, waitMs: 1000, pollMs: 5 });
  const res = await other.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.calls, 2);
});

test('a duplicate gives up with IN_PROGRESS while the first is still running, then replays', async () => {
  const store = memoryStore();
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const ledger = memoryLedger(async () => {
    await gate;
    return 'ok';
  });
  const s1 = createPayments({ store, ledger });
  const s2 = createPayments({ store, ledger, waitMs: 30, pollMs: 5 });
  const first = s1.record(req());
  await sleep(5);
  await assert.rejects(s2.record(req()), (err) => err.code === 'IN_PROGRESS');
  release();
  const done = await first;
  const replay = await s2.record(req());
  assert.equal(replay.replayed, true);
  assert.equal(replay.paymentId, done.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('a restarted server replays payments recorded before the restart', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const before = await createPayments({ store, ledger }).record(req());
  const afterRestart = createPayments({ store, ledger });
  const res = await afterRestart.record(req());
  assert.equal(res.replayed, true);
  assert.equal(res.paymentId, before.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('reusing a key for a different payment is refused', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  await payments.record(req());
  await assert.rejects(payments.record(req({ amount: 1 })), (err) => err.code === 'IDEMPOTENCY_CONFLICT');
  await assert.rejects(payments.record(req({ orderId: 'order-2' })), (err) => err.code === 'IDEMPOTENCY_CONFLICT');
  assert.equal(ledger.booked.length, 1);
});

test('invalid input is refused with code VALIDATION and nothing is booked', async () => {
  const ledger = memoryLedger();
  const store = memoryStore();
  const payments = createPayments({ store, ledger });
  const bad = [
    undefined,
    null,
    'x',
    [],
    req({ idempotencyKey: undefined }),
    req({ idempotencyKey: '' }),
    req({ idempotencyKey: '   ' }),
    req({ idempotencyKey: 42 }),
    req({ idempotencyKey: 'k'.repeat(256) }),
    req({ orderId: undefined }),
    req({ orderId: '' }),
    req({ orderId: {} }),
    req({ amount: 0 }),
    req({ amount: -5 }),
    req({ amount: 1.5 }),
    req({ amount: '100' }),
    req({ amount: NaN }),
    req({ amount: Infinity }),
    req({ amount: 2 ** 53 }),
    req({ currency: undefined }),
    req({ currency: 'vnd' }),
    req({ currency: 'VNDX' }),
    req({ currency: 704 }),
  ];
  for (const input of bad) {
    await assert.rejects(payments.record(input), (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.code, 'VALIDATION', `input ${JSON.stringify(input)}`);
      return true;
    });
  }
  assert.equal(ledger.calls, 0);
  assert.equal(store.data.size, 0);
});

test('createPayments needs a store and a ledger', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), TypeError);
  assert.throws(() => createPayments({ store: memoryStore() }), TypeError);
});
