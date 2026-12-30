// Tests for payments.mjs. Run: node --test
// Cases prefixed "TS-03" check Silk hoanganh8389/open-silk:trust.idempotency@0.1.0 R01:
// a retry after an error, a timeout or a crash does not duplicate the booking.
// Oracle: the number of ledger entries per paymentId (the real effect), not the
// return values of record().

import test from 'node:test';
import assert from 'node:assert/strict';
import { createPayments, paymentIdFor } from './payments.mjs';

function memoryStore() {
  const data = new Map();
  return {
    data,
    failSetOn: null, // (key, value) => boolean
    async get(key) {
      await tick();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await tick();
      if (this.failSetOn && this.failSetOn(key, value)) throw new Error('store down');
      data.set(key, JSON.stringify(value));
    },
  };
}

function memoryLedger() {
  const entries = [];
  return {
    entries,
    failNext: 0,
    gate: null, // a promise append waits for
    async append(payment) {
      await tick();
      if (this.gate) await this.gate;
      if (this.failNext > 0) {
        this.failNext--;
        throw new Error('ledger unavailable');
      }
      entries.push(structuredClone(payment));
    },
    count(paymentId) {
      return entries.filter((e) => e.paymentId === paymentId).length;
    },
  };
}

const tick = () => new Promise((r) => setImmediate(r));

const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'o-1', amount: 125000, currency: 'VND', ...over });

test('books a payment once and returns it', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });
  const r = await payments.record(req());
  assert.deepEqual(r, { paymentId: paymentIdFor('k-1'), orderId: 'o-1', amount: 125000, currency: 'VND', replayed: false });
  assert.deepEqual(ledger.entries, [{ paymentId: r.paymentId, orderId: 'o-1', amount: 125000, currency: 'VND' }]);
});

test('different keys book different payments', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const a = await payments.record(req({ idempotencyKey: 'a' }));
  const b = await payments.record(req({ idempotencyKey: 'b' }));
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.entries.length, 2);
});

test('TS-03 sequential retry is replayed, not re-booked', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const first = await payments.record(req());
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, first.paymentId);
  assert.equal(ledger.count(first.paymentId), 1);
});

test('TS-03 concurrent retries while the first is running book once', async () => {
  const ledger = memoryLedger();
  let open;
  ledger.gate = new Promise((r) => (open = r));
  const payments = createPayments({ store: memoryStore(), ledger });
  const calls = Array.from({ length: 10 }, () => payments.record(req()));
  await tick();
  open();
  const results = await Promise.all(calls);
  assert.equal(ledger.entries.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.ok(results.every((r) => r.paymentId === paymentIdFor('k-1')));
});

test('TS-03 retry after a ledger failure books exactly once', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store: memoryStore(), ledger });
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  assert.equal(ledger.entries.length, 0);
  const r = await payments.record(req());
  assert.equal(r.replayed, false);
  assert.equal(ledger.count(r.paymentId), 1);
  assert.equal((await payments.record(req())).replayed, true);
  assert.equal(ledger.count(r.paymentId), 1);
});

test('TS-03 concurrent callers share the failure, then a retry books once', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store: memoryStore(), ledger });
  const results = await Promise.allSettled([payments.record(req()), payments.record(req())]);
  assert.ok(results.every((r) => r.status === 'rejected'));
  await payments.record(req());
  assert.equal(ledger.entries.length, 1);
});

test('TS-03 retry after restart is replayed from the store', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const first = await createPayments({ store, ledger }).record(req());
  const again = await createPayments({ store, ledger }).record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, first.paymentId);
  assert.equal(ledger.count(first.paymentId), 1);
});

test('TS-03 retry after restart following a ledger failure books once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.failNext = 1;
  await assert.rejects(createPayments({ store, ledger }).record(req()));
  const r = await createPayments({ store, ledger }).record(req());
  assert.equal(r.replayed, false);
  assert.equal(ledger.count(r.paymentId), 1);
});

test('TS-03 crash after booking, before recording success: restarted app does not re-book', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  // The "done" write never lands: the process dies right after ledger.append.
  store.failSetOn = (_k, v) => v.state === 'done';
  const r = await createPayments({ store, ledger }).record(req());
  store.failSetOn = null;
  const restarted = createPayments({ store, ledger });
  await assert.rejects(restarted.record(req()), (e) => e.code === 'IN_PROGRESS' && e.paymentId === r.paymentId);
  assert.equal(ledger.count(r.paymentId), 1);
});

test('TS-03 a second app instance does not book while the first is still running', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  let open;
  ledger.gate = new Promise((r) => (open = r));
  const a = createPayments({ store, ledger }).record(req());
  while (!store.data.size) await tick();
  await assert.rejects(createPayments({ store, ledger }).record(req()), { code: 'IN_PROGRESS' });
  open();
  await a;
  const later = await createPayments({ store, ledger }).record(req());
  assert.equal(later.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('same process keeps replaying when the store lost the success write', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  store.failSetOn = (_k, v) => v.state === 'done';
  const payments = createPayments({ store, ledger });
  await payments.record(req());
  assert.equal((await payments.record(req())).replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('reusing a key for a different payment is refused and books nothing', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  await payments.record(req());
  await assert.rejects(payments.record(req({ amount: 1 })), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(payments.record(req({ orderId: 'o-2' })), { code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(ledger.entries.length, 1);
});

test('invalid input is refused with code VALIDATION and books nothing', async () => {
  const ledger = memoryLedger();
  const store = memoryStore();
  const payments = createPayments({ store, ledger });
  const bad = [
    undefined,
    null,
    'x',
    [],
    req({ idempotencyKey: '' }),
    req({ idempotencyKey: '   ' }),
    req({ idempotencyKey: 5 }),
    req({ idempotencyKey: 'x'.repeat(256) }),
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
  for (const b of bad) {
    await assert.rejects(payments.record(b), (e) => e instanceof Error && e.code === 'VALIDATION', JSON.stringify(b));
  }
  assert.equal(ledger.entries.length, 0);
  assert.equal(store.data.size, 0);
});

test('ledger receives a copy, so callers cannot mutate the booked payment', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const r = await payments.record(req());
  r.amount = 1;
  assert.equal(ledger.entries[0].amount, 125000);
});
