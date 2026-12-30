import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// A store that round-trips through JSON, like a real persisted store.
function memoryStore() {
  const data = new Map();
  return {
    data,
    failSetsMatching: null,
    async get(key) {
      await Promise.resolve();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await Promise.resolve();
      if (this.failSetsMatching && this.failSetsMatching(value)) throw new Error('store down');
      data.set(key, JSON.stringify(value));
    },
  };
}

function memoryLedger() {
  return {
    entries: [],
    failuresLeft: 0,
    delayMs: 0,
    async append(payment) {
      if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
      if (this.failuresLeft > 0) {
        this.failuresLeft -= 1;
        throw new Error('ledger unavailable');
      }
      this.entries.push(structuredClone(payment));
    },
  };
}

const request = (overrides = {}) => ({
  idempotencyKey: 'key-1',
  orderId: 'order-1',
  amount: 1250,
  currency: 'USD',
  ...overrides,
});

test('books a payment once and returns it', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const res = await payments.record(request());

  assert.equal(typeof res.paymentId, 'string');
  assert.ok(res.paymentId.length > 0);
  assert.deepEqual(res, { paymentId: res.paymentId, orderId: 'order-1', amount: 1250, currency: 'USD', replayed: false });
  assert.deepEqual(ledger.entries, [{ paymentId: res.paymentId, orderId: 'order-1', amount: 1250, currency: 'USD' }]);
});

test('a repeated request is replayed, not booked again', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const first = await payments.record(request());
  const second = await payments.record(request());

  assert.equal(ledger.entries.length, 1);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(first.replayed, false);
  assert.equal(second.replayed, true);
});

test('concurrent requests with the same key book once', async () => {
  const ledger = memoryLedger();
  ledger.delayMs = 20;
  const payments = createPayments({ store: memoryStore(), ledger });

  const results = await Promise.all(Array.from({ length: 10 }, () => payments.record(request())));

  assert.equal(ledger.entries.length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
});

test('different keys book different payments', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const [a, b] = await Promise.all([
    payments.record(request({ idempotencyKey: 'a' })),
    payments.record(request({ idempotencyKey: 'b' })),
  ]);

  assert.equal(ledger.entries.length, 2);
  assert.notEqual(a.paymentId, b.paymentId);
});

test('after a ledger failure the retry books exactly once, with the same paymentId', async () => {
  const ledger = memoryLedger();
  ledger.failuresLeft = 1;
  let seenId;
  const append = ledger.append.bind(ledger);
  ledger.append = async (p) => {
    seenId ??= p.paymentId;
    return append(p);
  };
  const payments = createPayments({ store: memoryStore(), ledger });

  await assert.rejects(payments.record(request()), /ledger unavailable/);
  assert.equal(ledger.entries.length, 0);

  const retry = await payments.record(request());
  assert.equal(retry.replayed, false);
  assert.equal(retry.paymentId, seenId);
  assert.equal(ledger.entries.length, 1);

  const again = await payments.record(request());
  assert.equal(again.replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('concurrent requests during a failing booking all fail, then a retry books once', async () => {
  const ledger = memoryLedger();
  ledger.failuresLeft = 1;
  ledger.delayMs = 10;
  const payments = createPayments({ store: memoryStore(), ledger });

  const settled = await Promise.allSettled([payments.record(request()), payments.record(request())]);
  assert.deepEqual(settled.map((s) => s.status), ['rejected', 'rejected']);
  assert.equal(ledger.entries.length, 0);

  await payments.record(request());
  assert.equal(ledger.entries.length, 1);
});

test('after a restart the same request is replayed from the store', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();

  const first = await createPayments({ store, ledger }).record(request());
  const afterRestart = await createPayments({ store, ledger }).record(request());

  assert.equal(ledger.entries.length, 1);
  assert.equal(afterRestart.paymentId, first.paymentId);
  assert.equal(afterRestart.replayed, true);
});

test('after a failure and a restart the retry books once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  ledger.failuresLeft = 1;

  await assert.rejects(createPayments({ store, ledger }).record(request()));
  const res = await createPayments({ store, ledger }).record(request());

  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('a booking interrupted after the ledger write is never booked again', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  // The 'booked' marker cannot be saved: simulates the app dying right after append.
  store.failSetsMatching = (v) => v.state === 'booked';
  const first = await createPayments({ store, ledger }).record(request());
  assert.equal(first.replayed, false);
  store.failSetsMatching = null;

  const afterRestart = createPayments({ store, ledger });
  await assert.rejects(afterRestart.record(request()), (err) => {
    assert.equal(err.code, 'PAYMENT_PENDING');
    assert.equal(err.paymentId, first.paymentId);
    return true;
  });
  assert.equal(ledger.entries.length, 1);
});

test('the same process still replays when the booked marker could not be saved', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  store.failSetsMatching = (v) => v.state === 'booked';
  const payments = createPayments({ store, ledger });

  const first = await payments.record(request());
  const second = await payments.record(request());

  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('nothing is booked when the pending marker cannot be saved', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  store.failSetsMatching = (v) => v.state === 'pending';
  const payments = createPayments({ store, ledger });

  await assert.rejects(payments.record(request()), /store down/);
  assert.equal(ledger.entries.length, 0);

  store.failSetsMatching = null;
  await payments.record(request());
  assert.equal(ledger.entries.length, 1);
});

test('reusing a key for a different payment is refused', async () => {
  const ledger = memoryLedger();
  const store = memoryStore();
  const payments = createPayments({ store, ledger });
  await payments.record(request());

  for (const change of [{ amount: 999 }, { orderId: 'order-2' }, { currency: 'EUR' }]) {
    await assert.rejects(payments.record(request(change)), { code: 'IDEMPOTENCY_CONFLICT' });
    await assert.rejects(createPayments({ store, ledger }).record(request(change)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.entries.length, 1);
});

test('a conflicting request during an in-flight booking is refused', async () => {
  const ledger = memoryLedger();
  ledger.delayMs = 10;
  const payments = createPayments({ store: memoryStore(), ledger });

  const first = payments.record(request());
  await assert.rejects(payments.record(request({ amount: 1 })), { code: 'IDEMPOTENCY_CONFLICT' });
  await first;
  assert.equal(ledger.entries.length, 1);
});

test('invalid input is refused with code VALIDATION and books nothing', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });

  const invalid = [
    undefined,
    null,
    'x',
    [],
    request({ idempotencyKey: undefined }),
    request({ idempotencyKey: '' }),
    request({ idempotencyKey: '   ' }),
    request({ idempotencyKey: 42 }),
    request({ idempotencyKey: 'k'.repeat(256) }),
    request({ orderId: '' }),
    request({ orderId: 7 }),
    request({ amount: 0 }),
    request({ amount: -5 }),
    request({ amount: 12.5 }),
    request({ amount: '1250' }),
    request({ amount: NaN }),
    request({ amount: Infinity }),
    request({ amount: Number.MAX_SAFE_INTEGER + 1 }),
    request({ currency: 'usd' }),
    request({ currency: 'US' }),
    request({ currency: undefined }),
  ];
  for (const input of invalid) {
    await assert.rejects(payments.record(input), (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.code, 'VALIDATION', `input ${JSON.stringify(input)}`);
      return true;
    });
  }
  assert.equal(ledger.entries.length, 0);
});

test('createPayments refuses a missing store or ledger', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), TypeError);
  assert.throws(() => createPayments({ store: memoryStore() }), TypeError);
});
