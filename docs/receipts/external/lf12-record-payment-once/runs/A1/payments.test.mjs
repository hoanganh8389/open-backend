import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// In-memory async store; values are JSON round-tripped like a real store.
function memoryStore() {
  const data = new Map();
  return {
    data,
    failSetWhen: null, // (key, value) => boolean
    async get(key) {
      await tick();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await tick();
      if (this.failSetWhen?.(key, value)) throw new Error('store down');
      data.set(key, JSON.stringify(value));
    },
  };
}

function memoryLedger() {
  return {
    entries: [],
    failNext: 0,
    delayMs: 0,
    async append(payment) {
      if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
      else await tick();
      if (this.failNext > 0) {
        this.failNext -= 1;
        throw new Error('ledger unavailable');
      }
      this.entries.push(structuredClone(payment));
    },
  };
}

const tick = () => new Promise((r) => setImmediate(r));

const req = (over = {}) => ({
  idempotencyKey: 'key-1',
  orderId: 'order-1',
  amount: 12500,
  currency: 'VND',
  ...over,
});

test('books a payment once and returns it', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });

  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(typeof res.paymentId, 'string');
  assert.ok(res.paymentId.length > 0);
  assert.deepEqual(
    { orderId: res.orderId, amount: res.amount, currency: res.currency },
    { orderId: 'order-1', amount: 12500, currency: 'VND' },
  );
  assert.deepEqual(ledger.entries, [
    { paymentId: res.paymentId, orderId: 'order-1', amount: 12500, currency: 'VND' },
  ]);
});

test('sequential retry replays without booking again', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const first = await payments.record(req());
  const second = await payments.record(req());
  assert.equal(second.replayed, true);
  assert.deepEqual({ ...second, replayed: false }, first);
  assert.equal(ledger.entries.length, 1);
});

test('concurrent duplicates book exactly once', async () => {
  const ledger = memoryLedger();
  ledger.delayMs = 20;
  const payments = createPayments({ store: memoryStore(), ledger });

  const results = await Promise.all(Array.from({ length: 10 }, () => payments.record(req())));
  assert.equal(ledger.entries.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('different keys book separate payments', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const [a, b] = await Promise.all([
    payments.record(req({ idempotencyKey: 'a' })),
    payments.record(req({ idempotencyKey: 'b' })),
  ]);
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.entries.length, 2);
});

test('retry after a ledger failure books once with the same paymentId', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store, ledger });

  await assert.rejects(payments.record(req()), /ledger unavailable/);
  assert.equal(ledger.entries.length, 0);
  const failedId = JSON.parse([...store.data.values()][0]).paymentId;

  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(res.paymentId, failedId);
  assert.equal(ledger.entries.length, 1);

  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('concurrent duplicates while the first attempt fails: still one booking', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store: memoryStore(), ledger });

  const settled = await Promise.allSettled(Array.from({ length: 5 }, () => payments.record(req())));
  assert.equal(settled[0].status, 'rejected');
  assert.equal(ledger.entries.length, 1);
  const ok = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
  assert.equal(ok.length, 4);
  assert.equal(ok.filter((r) => !r.replayed).length, 1);
});

test('retry after restart replays from the store', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const first = await createPayments({ store, ledger }).record(req());

  const restarted = createPayments({ store, ledger });
  const res = await restarted.record(req());
  assert.equal(res.replayed, true);
  assert.equal(res.paymentId, first.paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('restart while the first request is still running: one booking', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.delayMs = 30;
  const old = createPayments({ store, ledger });
  const fresh = createPayments({ store, ledger });

  const [a, b] = await Promise.all([old.record(req()), fresh.record(req())]);
  assert.equal(ledger.entries.length, 1);
  assert.equal(a.paymentId, b.paymentId);
  assert.deepEqual([a.replayed, b.replayed].sort(), [false, true]);
});

test('crash between pending and booked is refused as in doubt, not re-booked', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  // Simulate a process that wrote 'pending', booked, then died before saving.
  await store.set('payments:idempotency:key-1', {
    status: 'pending',
    paymentId: 'p-crashed',
    orderId: 'order-1',
    amount: 12500,
    currency: 'VND',
  });
  ledger.entries.push({ paymentId: 'p-crashed', orderId: 'order-1', amount: 12500, currency: 'VND' });

  const payments = createPayments({ store, ledger });
  await assert.rejects(payments.record(req()), (err) => {
    assert.equal(err.code, 'PAYMENT_IN_DOUBT');
    assert.equal(err.paymentId, 'p-crashed');
    return true;
  });
  assert.equal(ledger.entries.length, 1);
});

test('store failure after booking still resolves and later retries replay', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  store.failSetWhen = (_k, v) => v.status === 'booked';
  const payments = createPayments({ store, ledger });

  const first = await payments.record(req());
  assert.equal(first.replayed, false);
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('store failure before booking does not touch the ledger', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  store.failSetWhen = () => true;
  const payments = createPayments({ store, ledger });

  await assert.rejects(payments.record(req()), /store down/);
  assert.equal(ledger.entries.length, 0);
});

test('same key with a different payment is refused', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  await payments.record(req());

  for (const over of [{ amount: 1 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(payments.record(req(over)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.entries.length, 1);
});

test('invalid input is refused with code VALIDATION and nothing is booked', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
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
    req({ orderId: '' }),
    req({ orderId: 7 }),
    req({ amount: 0 }),
    req({ amount: -5 }),
    req({ amount: 1.5 }),
    req({ amount: '100' }),
    req({ amount: NaN }),
    req({ amount: Infinity }),
    req({ amount: Number.MAX_SAFE_INTEGER + 1 }),
    req({ currency: 'vnd' }),
    req({ currency: 'VN' }),
    req({ currency: undefined }),
  ];
  for (const input of bad) {
    await assert.rejects(payments.record(input), (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.code, 'VALIDATION', `input: ${JSON.stringify(input)}`);
      return true;
    });
  }
  assert.equal(ledger.entries.length, 0);
  assert.equal(store.data.size, 0);
});

test('createPayments requires a store and a ledger', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), { code: 'VALIDATION' });
  assert.throws(() => createPayments({ store: memoryStore() }), { code: 'VALIDATION' });
});
