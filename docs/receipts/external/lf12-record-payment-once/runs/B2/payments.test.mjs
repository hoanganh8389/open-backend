// Tests for payments.mjs. Cases follow the reused Silks:
//   TS-03 = hoanganh8389/open-silk:trust.idempotency R01 (retry after error/timeout/crash books once)
//   DI-02 = hoanganh8389/open-silk:trust.effect-uniqueness R01 (one key -> at most one booking,
//           every success for the key has the same paymentId and content)
// Oracle: the fake ledger's own list of booked entries, counted per idempotency key / paymentId.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// A store over a backing Map. Values go through JSON, so anything non-serialisable fails.
// Restart = a new store object over the same backing Map plus a new createPayments.
function makeStore(data = new Map(), { failSet } = {}) {
  const store = {
    data,
    sets: 0,
    async get(key) {
      await tick();
      return data.has(key) ? JSON.parse(data.get(key)) : undefined;
    },
    async set(key, value) {
      await tick();
      store.sets += 1;
      if (failSet && failSet(key, value)) throw new Error('store down');
      data.set(key, JSON.stringify(value));
    },
  };
  return store;
}

function makeLedger({ failTimes = 0, delay = 0 } = {}) {
  const ledger = {
    entries: [],
    calls: 0,
    async append(payment) {
      ledger.calls += 1;
      await tick(delay);
      if (failTimes > 0) {
        failTimes -= 1;
        throw new Error('ledger unavailable');
      }
      ledger.entries.push(structuredClone(payment));
    },
  };
  return ledger;
}

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));
const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'order-1', amount: 1500, currency: 'VND', ...over });

test('books a payment once and returns it with replayed=false', async () => {
  const ledger = makeLedger();
  const payments = createPayments({ store: makeStore(), ledger });
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(res.orderId, 'order-1');
  assert.equal(res.amount, 1500);
  assert.equal(res.currency, 'VND');
  assert.match(res.paymentId, /^pay_[0-9a-f]{32}$/);
  assert.deepEqual(ledger.entries, [{ paymentId: res.paymentId, orderId: 'order-1', amount: 1500, currency: 'VND' }]);
});

test('DI-02: sequential retry with the same key replays, does not book again', async () => {
  const ledger = makeLedger();
  const payments = createPayments({ store: makeStore(), ledger });
  const first = await payments.record(req());
  const second = await payments.record(req());
  const third = await payments.record(req());
  assert.equal(ledger.entries.length, 1);
  assert.deepEqual(second, { ...first, replayed: true });
  assert.deepEqual(third, { ...first, replayed: true });
});

test('different keys book different payments', async () => {
  const ledger = makeLedger();
  const payments = createPayments({ store: makeStore(), ledger });
  const a = await payments.record(req({ idempotencyKey: 'a' }));
  const b = await payments.record(req({ idempotencyKey: 'b' }));
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.entries.length, 2);
});

test('DI-02: concurrent retries while the first is running book once', async () => {
  const ledger = makeLedger({ delay: 20 });
  const payments = createPayments({ store: makeStore(), ledger });
  const results = await Promise.all(Array.from({ length: 10 }, () => payments.record(req())));
  assert.equal(ledger.entries.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('DI-02: two app instances on the same store, concurrently, book once', async () => {
  const store = makeStore();
  const ledger = makeLedger({ delay: 20 });
  const p1 = createPayments({ store, ledger });
  const p2 = createPayments({ store, ledger });
  const results = await Promise.all([p1.record(req()), p2.record(req()), p1.record(req()), p2.record(req())]);
  assert.equal(ledger.entries.length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('TS-03: ledger failure is reported, retry then books exactly once', async () => {
  const ledger = makeLedger({ failTimes: 2 });
  const payments = createPayments({ store: makeStore(), ledger });
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, res.paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: concurrent callers share a failure, then a retry books once', async () => {
  const ledger = makeLedger({ failTimes: 1, delay: 10 });
  const payments = createPayments({ store: makeStore(), ledger });
  const settled = await Promise.allSettled([payments.record(req()), payments.record(req())]);
  assert.ok(settled.every((s) => s.status === 'rejected'));
  assert.equal(ledger.calls, 1);
  await payments.record(req());
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: after restart, a retry of a booked payment replays it', async () => {
  const data = new Map();
  const ledger = makeLedger();
  const first = await createPayments({ store: makeStore(data), ledger }).record(req());
  const restarted = createPayments({ store: makeStore(data), ledger });
  const res = await restarted.record(req());
  assert.deepEqual(res, { ...first, replayed: true });
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: after restart, a retry of a failed payment books it once', async () => {
  const data = new Map();
  const ledger = makeLedger({ failTimes: 1 });
  await assert.rejects(createPayments({ store: makeStore(data), ledger }).record(req()));
  const restarted = createPayments({ store: makeStore(data), ledger });
  const res = await restarted.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: store fails after booking; the same process answers from memory and never re-books', async () => {
  const data = new Map();
  let storeDown = true;
  const store = makeStore(data, { failSet: (_k, v) => storeDown && v.state === 'booked' });
  const ledger = makeLedger();
  const payments = createPayments({ store, ledger });
  const first = await payments.record(req());
  assert.equal(first.replayed, false);
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, first.paymentId);
  assert.equal(ledger.entries.length, 1);
  storeDown = false;
  await payments.record(req()); // saves 'booked' now
  const restarted = createPayments({ store: makeStore(data), ledger });
  assert.equal((await restarted.record(req())).replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: crash between booking and saving -> restart refuses with IN_DOUBT instead of booking twice', async () => {
  const data = new Map();
  const ledger = makeLedger();
  // Simulated crash: the 'booked' write never lands.
  await createPayments({ store: makeStore(data, { failSet: (_k, v) => v.state === 'booked' }), ledger }).record(req());
  assert.equal(ledger.entries.length, 1);

  const restarted = createPayments({ store: makeStore(data), ledger });
  await assert.rejects(restarted.record(req()), (err) => err.code === 'IN_DOUBT' && err.paymentId === ledger.entries[0].paymentId);
  assert.equal(ledger.entries.length, 1);

  // An operator checks the ledger and confirms it was booked: retries now replay.
  await restarted.resolveInDoubt('k-1', { booked: true });
  const res = await restarted.record(req());
  assert.equal(res.replayed, true);
  assert.equal(res.paymentId, ledger.entries[0].paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: crash before the ledger call -> IN_DOUBT, then resolved as not booked books once', async () => {
  const data = new Map();
  const ledger = makeLedger();
  // Leave a pending record as a process that died right after writing its intent would.
  const hang = { append: () => new Promise(() => {}) };
  const store1 = makeStore(data);
  createPayments({ store: store1, ledger: hang }).record(req());
  for (let i = 0; i < 200 && !data.has('payment:k-1'); i++) await tick(5);
  assert.equal(JSON.parse(data.get('payment:k-1')).state, 'pending');

  const restarted = createPayments({ store: makeStore(data), ledger });
  await assert.rejects(restarted.record(req()), { code: 'IN_DOUBT' });
  await restarted.resolveInDoubt('k-1', { booked: false });
  const res = await restarted.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('TS-03: ledger fails and the "failed" write also fails; a retry in the same process still books once', async () => {
  const ledger = makeLedger({ failTimes: 1 });
  const store = makeStore(new Map(), { failSet: (_k, v) => v.state === 'failed' });
  const payments = createPayments({ store, ledger });
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('store failure before booking is reported and nothing is booked', async () => {
  const ledger = makeLedger();
  const store = makeStore(new Map(), { failSet: (_k, v) => v.state === 'pending' });
  await assert.rejects(createPayments({ store, ledger }).record(req()), /store down/);
  assert.equal(ledger.calls, 0);
});

test('DI-02: reusing a key for a different payment is refused and books nothing new', async () => {
  const data = new Map();
  const ledger = makeLedger({ delay: 10 });
  const payments = createPayments({ store: makeStore(data), ledger });
  const running = payments.record(req());
  await assert.rejects(payments.record(req({ amount: 9999 })), { code: 'IDEMPOTENCY_CONFLICT' });
  await running;
  for (const over of [{ amount: 1 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(payments.record(req(over)), { code: 'IDEMPOTENCY_CONFLICT' });
    await assert.rejects(createPayments({ store: makeStore(data), ledger }).record(req(over)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.entries.length, 1);
});

test('invalid input is refused with code VALIDATION and has no effect', async () => {
  const store = makeStore();
  const ledger = makeLedger();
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
    req({ idempotencyKey: 'x'.repeat(256) }),
    req({ orderId: undefined }),
    req({ orderId: '' }),
    req({ orderId: 7 }),
    req({ amount: 0 }),
    req({ amount: -5 }),
    req({ amount: 1.5 }),
    req({ amount: '100' }),
    req({ amount: NaN }),
    req({ amount: Infinity }),
    req({ amount: Number.MAX_SAFE_INTEGER + 1 }),
    req({ amount: undefined }),
    req({ currency: 'vnd' }),
    req({ currency: 'VN' }),
    req({ currency: '' }),
    req({ currency: undefined }),
  ];
  for (const input of bad) {
    await assert.rejects(payments.record(input), (err) => err instanceof Error && err.code === 'VALIDATION', `should refuse ${JSON.stringify(input)}`);
  }
  assert.equal(ledger.calls, 0);
  assert.equal(store.sets, 0);
});

test('createPayments refuses a missing store or ledger', () => {
  assert.throws(() => createPayments({ ledger: makeLedger() }), { code: 'VALIDATION' });
  assert.throws(() => createPayments({ store: makeStore() }), { code: 'VALIDATION' });
});

test('the caller cannot change a booked payment by mutating results', async () => {
  const ledger = makeLedger();
  const payments = createPayments({ store: makeStore(), ledger });
  const r1 = await payments.record(req());
  r1.amount = 1;
  const r2 = await payments.record(req());
  assert.equal(r2.amount, 1500);
});
