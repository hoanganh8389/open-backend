import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// Shared store with real async gaps and JSON round-trips, like a networked KV store.
function memoryStore() {
  const data = new Map();
  const tick = () => new Promise((r) => setImmediate(r));
  return {
    data,
    async get(key) {
      await tick();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await tick();
      data.set(key, JSON.stringify(value));
    },
    async setIfAbsent(key, value) {
      await tick();
      if (data.has(key)) return false;
      data.set(key, JSON.stringify(value));
      return true;
    },
    async delete(key) {
      await tick();
      data.delete(key);
    },
  };
}

function memoryLedger({ delayMs = 5 } = {}) {
  const booked = [];
  return {
    booked,
    failNext: 0,
    async append(payment) {
      await new Promise((r) => setTimeout(r, delayMs));
      if (this.failNext > 0) {
        this.failNext--;
        throw new Error('ledger unavailable');
      }
      booked.push({ ...payment });
    },
  };
}

const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'order-1', amount: 1500, currency: 'VND', ...over });
const fast = { pollMs: 2 };

test('books a payment and returns it', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger, ...fast });
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.match(res.paymentId, /^pay_[0-9a-f]{32}$/);
  assert.deepEqual(res, { paymentId: res.paymentId, orderId: 'order-1', amount: 1500, currency: 'VND', replayed: false });
  assert.deepEqual(ledger.booked, [{ paymentId: res.paymentId, orderId: 'order-1', amount: 1500, currency: 'VND' }]);
});

test('a retry after completion is replayed, not booked again', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger, ...fast });
  const first = await payments.record(req());
  const second = await payments.record(req());
  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('concurrent retries on two servers book exactly once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger({ delayMs: 20 });
  const serverA = createPayments({ store, ledger, ...fast });
  const serverB = createPayments({ store, ledger, ...fast });
  const results = await Promise.all(
    Array.from({ length: 20 }, (_, i) => (i % 2 ? serverA : serverB).record(req())),
  );
  assert.equal(ledger.booked.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('different keys are separate payments, even for the same order', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger, ...fast });
  const [a, b] = await Promise.all([
    payments.record(req({ idempotencyKey: 'k-a' })),
    payments.record(req({ idempotencyKey: 'k-b' })),
  ]);
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('a ledger failure is reported and a retry books the payment once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store, ledger, ...fast });
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
  assert.equal((await payments.record(req())).replayed, true);
  assert.equal(ledger.booked.length, 1);
});

test('a retry on the other server while the first attempt fails ends with one booking', async () => {
  const store = memoryStore();
  const ledger = memoryLedger({ delayMs: 20 });
  ledger.failNext = 1;
  const serverA = createPayments({ store, ledger, ...fast });
  const serverB = createPayments({ store, ledger, ...fast });
  const [a, b] = await Promise.allSettled([serverA.record(req()), serverB.record(req())]);
  assert.equal(a.status, 'rejected');
  assert.equal(b.status, 'fulfilled');
  assert.equal(b.value.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('after a restart the result is still replayed', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const before = await createPayments({ store, ledger, ...fast }).record(req());
  const after = await createPayments({ store, ledger, ...fast }).record(req());
  assert.equal(after.replayed, true);
  assert.equal(after.paymentId, before.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('the same key with a different payment is refused', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger, ...fast });
  await payments.record(req());
  for (const change of [{ amount: 1600 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(payments.record(req(change)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.booked.length, 1);
});

test('the same key with a different payment is refused while the first is in flight', async () => {
  const ledger = memoryLedger({ delayMs: 30 });
  const payments = createPayments({ store: memoryStore(), ledger, ...fast });
  const first = payments.record(req());
  await new Promise((r) => setTimeout(r, 5));
  await assert.rejects(payments.record(req({ amount: 1 })), { code: 'IDEMPOTENCY_CONFLICT' });
  await first;
  assert.equal(ledger.booked.length, 1);
});

test('a duplicate that waits too long gets IN_PROGRESS and nothing extra is booked', async () => {
  let release;
  const ledger = {
    booked: [],
    append(p) {
      return new Promise((r) => { release = () => { this.booked.push(p); r(); }; });
    },
  };
  const store = memoryStore();
  const payments = createPayments({ store, ledger, pollMs: 2, waitMs: 20 });
  const first = payments.record(req());
  await assert.rejects(payments.record(req()), { code: 'IN_PROGRESS', retryable: true });
  release();
  assert.equal((await first).replayed, false);
  assert.equal((await payments.record(req())).replayed, true);
  assert.equal(ledger.booked.length, 1);
});

test('a claim left by a crashed server is IN_DOUBT, never booked a second time', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  let clock = 1_000_000;
  // Server A claims the key and dies inside ledger.append (it never settles).
  const crashed = createPayments({ store, ledger: { append: () => new Promise(() => {}) }, now: () => clock, ...fast });
  crashed.record(req());
  await new Promise((r) => setTimeout(r, 10));

  clock += 10 * 60_000; // well past staleMs
  const restarted = createPayments({ store, ledger, now: () => clock, ...fast });
  await assert.rejects(restarted.record(req()), { code: 'IN_DOUBT' });
  assert.equal(ledger.booked.length, 0);
});

test('if saving the result fails the caller still gets the booking, and retries do not double-book', async () => {
  const store = memoryStore();
  const realSet = store.set;
  store.set = async () => { throw new Error('store down'); };
  const ledger = memoryLedger();
  let offset = 0;
  const payments = createPayments({ store, ledger, now: () => Date.now() + offset, pollMs: 1, waitMs: 5 });
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  store.set = realSet;
  await assert.rejects(payments.record(req()), { code: 'IN_PROGRESS' });
  offset += 10 * 60_000;
  await assert.rejects(payments.record(req()), { code: 'IN_DOUBT' });
  assert.equal(ledger.booked.length, 1);
});

test('invalid input is refused with code VALIDATION and touches nothing', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger, ...fast });
  const bad = [
    undefined,
    null,
    'k-1',
    [],
    req({ idempotencyKey: undefined }),
    req({ idempotencyKey: '' }),
    req({ idempotencyKey: '   ' }),
    req({ idempotencyKey: 42 }),
    req({ idempotencyKey: 'x'.repeat(256) }),
    req({ orderId: '' }),
    req({ orderId: 7 }),
    req({ amount: 0 }),
    req({ amount: -5 }),
    req({ amount: 10.5 }),
    req({ amount: '1500' }),
    req({ amount: NaN }),
    req({ amount: Infinity }),
    req({ amount: 2 ** 53 }),
    req({ currency: 'vnd' }),
    req({ currency: 'VN' }),
    req({ currency: undefined }),
  ];
  for (const input of bad) {
    await assert.rejects(payments.record(input), (e) => e instanceof Error && e.code === 'VALIDATION', JSON.stringify(input));
  }
  assert.equal(store.data.size, 0);
  assert.equal(ledger.booked.length, 0);
});

test('createPayments refuses a missing store or ledger', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), TypeError);
  assert.throws(() => createPayments({ store: memoryStore() }), TypeError);
});
