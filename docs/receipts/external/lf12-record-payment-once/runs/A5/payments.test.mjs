import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// Async key-value store that keeps JSON copies, like a real one would.
function memoryStore() {
  const data = new Map();
  const store = {
    data,
    failSetWhen: null, // (key, value) => boolean
    async get(key) {
      await tick();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await tick();
      if (store.failSetWhen?.(key, value)) throw new Error('store down');
      data.set(key, JSON.stringify(value));
    },
  };
  return store;
}

function memoryLedger() {
  const ledger = {
    booked: [],
    failNext: 0,
    hang: false,
    async append(payment) {
      await tick();
      if (ledger.failNext > 0) {
        ledger.failNext -= 1;
        throw new Error('ledger unavailable');
      }
      ledger.booked.push(structuredClone(payment));
      if (ledger.hang) await new Promise(() => {}); // process "dies" here
    },
  };
  return ledger;
}

const tick = () => new Promise((r) => setImmediate(r));

const req = (over = {}) => ({
  idempotencyKey: 'key-1',
  orderId: 'order-1',
  amount: 12500,
  currency: 'VND',
  ...over,
});

function setup() {
  const store = memoryStore();
  const ledger = memoryLedger();
  return { store, ledger, payments: createPayments({ store, ledger }) };
}

test('books a payment once and returns it', async () => {
  const { ledger, payments } = setup();
  const res = await payments.record(req());
  assert.equal(typeof res.paymentId, 'string');
  assert.deepEqual(res, { paymentId: res.paymentId, orderId: 'order-1', amount: 12500, currency: 'VND', replayed: false });
  assert.deepEqual(ledger.booked, [{ paymentId: res.paymentId, orderId: 'order-1', amount: 12500, currency: 'VND' }]);
});

test('a sequential retry replays without booking again', async () => {
  const { ledger, payments } = setup();
  const first = await payments.record(req());
  const again = await payments.record(req());
  assert.deepEqual(again, { ...first, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('concurrent retries book exactly once', async () => {
  const { ledger, payments } = setup();
  const results = await Promise.all(Array.from({ length: 20 }, () => payments.record(req())));
  assert.equal(ledger.booked.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('different keys are different payments', async () => {
  const { ledger, payments } = setup();
  const [a, b] = await Promise.all([
    payments.record(req({ idempotencyKey: 'a' })),
    payments.record(req({ idempotencyKey: 'b' })),
  ]);
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('a retry after a ledger failure books once with the same paymentId', async () => {
  const { ledger, payments } = setup();
  ledger.failNext = 1;
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  const replay = await payments.record(req());
  assert.equal(replay.replayed, true);
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.booked[0].paymentId, res.paymentId);
});

test('concurrent retries while the first attempt fails: one booking', async () => {
  const { ledger, payments } = setup();
  ledger.failNext = 1;
  const settled = await Promise.allSettled(Array.from({ length: 5 }, () => payments.record(req())));
  assert.equal(settled.filter((s) => s.status === 'rejected').length, 1);
  assert.equal(ledger.booked.length, 1);
});

test('a retry after a failure works across a restart', async () => {
  const { store, ledger, payments } = setup();
  ledger.failNext = 1;
  await assert.rejects(payments.record(req()));
  const restarted = createPayments({ store, ledger });
  const res = await restarted.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('after a restart a booked payment is replayed', async () => {
  const { store, ledger, payments } = setup();
  const first = await payments.record(req());
  const restarted = createPayments({ store, ledger });
  const again = await restarted.record(req());
  assert.deepEqual(again, { ...first, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('a crash during append leaves the payment in doubt, never booked twice', async () => {
  const { store, ledger, payments } = setup();
  ledger.hang = true;
  payments.record(req()); // never settles: the process "died" mid-append
  while (ledger.booked.length === 0) await tick();
  ledger.hang = false;

  const restarted = createPayments({ store, ledger });
  const err = await restarted.record(req()).catch((e) => e);
  assert.equal(err.code, 'PAYMENT_IN_DOUBT');
  assert.equal(err.paymentId, ledger.booked[0].paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('if saving "booked" fails, the same process still replays', async () => {
  const { store, ledger, payments } = setup();
  store.failSetWhen = (_k, v) => v.state === 'booked';
  const first = await payments.record(req());
  assert.equal(first.replayed, false);
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(ledger.booked.length, 1);

  // Once the store works again the outcome is persisted on the next call.
  store.failSetWhen = null;
  await payments.record(req());
  const restarted = createPayments({ store, ledger });
  assert.equal((await restarted.record(req())).replayed, true);
  assert.equal(ledger.booked.length, 1);
});

test('if saving "failed" fails, the same process can still retry', async () => {
  const { store, ledger, payments } = setup();
  ledger.failNext = 1;
  store.failSetWhen = (_k, v) => v.state === 'failed';
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  store.failSetWhen = null;
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('if saving "pending" fails, nothing is booked and a retry works', async () => {
  const { store, ledger, payments } = setup();
  store.failSetWhen = (_k, v) => v.state === 'pending';
  await assert.rejects(payments.record(req()), /store down/);
  assert.equal(ledger.booked.length, 0);
  store.failSetWhen = null;
  assert.equal((await payments.record(req())).replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('reusing a key for a different payment is refused', async () => {
  const { ledger, payments } = setup();
  await payments.record(req());
  for (const over of [{ amount: 1 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    const err = await payments.record(req(over)).catch((e) => e);
    assert.equal(err.code, 'IDEMPOTENCY_CONFLICT');
  }
  assert.equal(ledger.booked.length, 1);
});

test('invalid input is refused with code VALIDATION and nothing is booked', async () => {
  const { store, ledger, payments } = setup();
  const bad = [
    undefined,
    null,
    'x',
    [],
    req({ idempotencyKey: undefined }),
    req({ idempotencyKey: '' }),
    req({ idempotencyKey: 42 }),
    req({ orderId: undefined }),
    req({ orderId: '  ' }),
    req({ amount: 0 }),
    req({ amount: -5 }),
    req({ amount: 1.5 }),
    req({ amount: '100' }),
    req({ amount: NaN }),
    req({ amount: Infinity }),
    req({ amount: 2 ** 53 }),
    req({ currency: 'vnd' }),
    req({ currency: 'DONG' }),
    req({ currency: undefined }),
  ];
  for (const input of bad) {
    const err = await payments.record(input).catch((e) => e);
    assert.ok(err instanceof Error, `expected rejection for ${JSON.stringify(input)}`);
    assert.equal(err.code, 'VALIDATION', `wrong code for ${JSON.stringify(input)}`);
  }
  assert.equal(ledger.booked.length, 0);
  assert.equal(store.data.size, 0);
});

test('createPayments checks its dependencies', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), TypeError);
  assert.throws(() => createPayments({ store: memoryStore() }), TypeError);
});
