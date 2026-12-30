import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// In-memory store that keeps JSON copies, like a real store would.
function memoryStore() {
  const data = new Map();
  return {
    data,
    failNextSet: 0,
    async get(key) {
      await Promise.resolve();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await Promise.resolve();
      if (this.failNextSet > 0) {
        this.failNextSet -= 1;
        throw new Error('store unavailable');
      }
      data.set(key, JSON.stringify(value));
    },
  };
}

function memoryLedger() {
  return {
    entries: [],
    failNext: 0,
    gate: null,
    async append(payment) {
      if (this.gate) await this.gate;
      if (this.failNext > 0) {
        this.failNext -= 1;
        throw new Error('ledger down');
      }
      this.entries.push({ ...payment });
    },
  };
}

function deferred() {
  let resolve;
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const base = { idempotencyKey: 'key-1', orderId: 'order-1', amount: 1250, currency: 'EUR' };

test('books a payment once and returns it', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });

  const result = await payments.record(base);

  assert.equal(result.replayed, false);
  assert.equal(result.orderId, 'order-1');
  assert.equal(result.amount, 1250);
  assert.equal(result.currency, 'EUR');
  assert.match(result.paymentId, /^pay_/);
  assert.deepEqual(ledger.entries, [
    { paymentId: result.paymentId, orderId: 'order-1', amount: 1250, currency: 'EUR' },
  ]);
});

test('a retry after success replays without booking again', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const first = await payments.record(base);
  const second = await payments.record({ ...base });

  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('different keys book different payments', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const a = await payments.record(base);
  const b = await payments.record({ ...base, idempotencyKey: 'key-2' });

  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.entries.length, 2);
});

test('concurrent requests with the same key book once', async () => {
  const ledger = memoryLedger();
  const gate = deferred();
  ledger.gate = gate.promise;
  const payments = createPayments({ store: memoryStore(), ledger });

  const calls = Array.from({ length: 10 }, () => payments.record({ ...base }));
  gate.resolve();
  const results = await Promise.all(calls);

  assert.equal(ledger.entries.length, 1);
  assert.equal(results.filter((r) => r.replayed === false).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('a retry after the ledger failed books it with the same paymentId', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store, ledger });

  await assert.rejects(payments.record(base), /ledger down/);
  assert.equal(ledger.entries.length, 0);

  const retry = await payments.record(base);
  assert.equal(retry.replayed, false);
  assert.equal(ledger.entries.length, 1);
  assert.equal(ledger.entries[0].paymentId, retry.paymentId);

  const again = await payments.record(base);
  assert.equal(again.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('a concurrent retry while the first attempt fails books once', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store: memoryStore(), ledger });

  const [first, second] = await Promise.allSettled([payments.record(base), payments.record(base)]);

  assert.equal(first.status, 'rejected');
  assert.equal(second.status, 'fulfilled');
  assert.equal(second.value.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('a retry after a restart replays from the store', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();

  const first = await createPayments({ store, ledger }).record(base);
  const second = await createPayments({ store, ledger }).record(base);

  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('a retry after a restart books a payment whose ledger call failed', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.failNext = 1;

  await assert.rejects(createPayments({ store, ledger }).record(base));
  const retry = await createPayments({ store, ledger }).record(base);

  assert.equal(retry.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('an unfinished attempt seen by another instance is refused, not booked twice', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const gate = deferred();
  ledger.gate = gate.promise;

  const running = createPayments({ store, ledger }).record(base);
  // Let the first instance save its pending record and reach the ledger.
  for (let i = 0; i < 10; i += 1) await Promise.resolve();

  const other = createPayments({ store, ledger });
  await assert.rejects(other.record(base), (err) => err.code === 'IN_PROGRESS' && /^pay_/.test(err.paymentId));

  gate.resolve();
  const done = await running;
  assert.equal(done.replayed, false);
  assert.equal(ledger.entries.length, 1);

  const replay = await other.record(base);
  assert.equal(replay.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('a booking whose store update failed is not booked again', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });

  // First set (pending) succeeds, the second (booked) fails.
  const realSet = store.set.bind(store);
  let calls = 0;
  store.set = async (key, value) => {
    calls += 1;
    if (calls === 2) throw new Error('store unavailable');
    return realSet(key, value);
  };

  const first = await payments.record(base);
  assert.equal(first.replayed, false);
  assert.equal(ledger.entries.length, 1);

  const retry = await payments.record(base);
  assert.equal(retry.replayed, true);
  assert.equal(retry.paymentId, first.paymentId);
  assert.equal(ledger.entries.length, 1);

  // The booking is now saved, so a restarted app replays it too.
  const afterRestart = await createPayments({ store, ledger }).record(base);
  assert.equal(afterRestart.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('the ledger is not called when the pending record cannot be saved', async () => {
  const store = memoryStore();
  store.failNextSet = 1;
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });

  await assert.rejects(payments.record(base), /store unavailable/);
  assert.equal(ledger.entries.length, 0);

  const retry = await payments.record(base);
  assert.equal(retry.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('reusing a key for a different payment is refused', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  await payments.record(base);
  for (const change of [{ amount: 999 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(payments.record({ ...base, ...change }), (err) => err.code === 'IDEMPOTENCY_CONFLICT');
  }
  assert.equal(ledger.entries.length, 1);
});

test('invalid input is refused with code VALIDATION and nothing is booked', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });

  const invalid = [
    undefined,
    null,
    'request',
    [],
    { ...base, idempotencyKey: undefined },
    { ...base, idempotencyKey: '' },
    { ...base, idempotencyKey: '   ' },
    { ...base, idempotencyKey: 42 },
    { ...base, idempotencyKey: 'k'.repeat(256) },
    { ...base, orderId: undefined },
    { ...base, orderId: '' },
    { ...base, amount: 0 },
    { ...base, amount: -5 },
    { ...base, amount: 12.5 },
    { ...base, amount: '1250' },
    { ...base, amount: Number.NaN },
    { ...base, amount: Number.POSITIVE_INFINITY },
    { ...base, amount: Number.MAX_SAFE_INTEGER + 1 },
    { ...base, currency: undefined },
    { ...base, currency: 'eur' },
    { ...base, currency: 'EURO' },
  ];
  for (const request of invalid) {
    await assert.rejects(
      payments.record(request),
      (err) => err instanceof Error && err.code === 'VALIDATION',
      `expected VALIDATION for ${JSON.stringify(request)}`,
    );
  }
  assert.equal(ledger.entries.length, 0);
  assert.equal(store.data.size, 0);
});

test('createPayments refuses a missing store or ledger', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), (err) => err.code === 'VALIDATION');
  assert.throws(() => createPayments({ store: memoryStore() }), (err) => err.code === 'VALIDATION');
  assert.throws(() => createPayments(), (err) => err.code === 'VALIDATION');
});
