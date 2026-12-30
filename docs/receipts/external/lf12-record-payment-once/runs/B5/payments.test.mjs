// Tests for payments.mjs. Run: node --test
// The oracle is the fake ledger's own list of booked entries, counted separately from
// what record() returns (Silks trust.idempotency TS-03 and trust.effect-uniqueness DI-02).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

function memoryStore() {
  const data = new Map();
  return {
    data,
    // Copy through JSON, like a real store that serializes values.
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

function fakeLedger() {
  const booked = [];
  const ledger = {
    booked,
    failNext: 0, // number of upcoming appends that throw without booking
    gate: null, // when set, append waits for this promise before booking
    async append(payment) {
      if (ledger.failNext > 0) {
        ledger.failNext--;
        throw new Error('ledger unavailable');
      }
      if (ledger.gate) await ledger.gate;
      await new Promise((r) => setTimeout(r, 5));
      booked.push(structuredClone(payment));
    },
  };
  return ledger;
}

const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'order-1', amount: 12500, currency: 'VND', ...over });

const bookedFor = (ledger, paymentId) => ledger.booked.filter((p) => p.paymentId === paymentId).length;

test('books a payment once and returns it with replayed false', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(res.orderId, 'order-1');
  assert.equal(res.amount, 12500);
  assert.equal(res.currency, 'VND');
  assert.equal(typeof res.paymentId, 'string');
  assert.deepEqual(ledger.booked, [{ paymentId: res.paymentId, orderId: 'order-1', amount: 12500, currency: 'VND' }]);
});

test('STAB TS-03: sequential retry replays without booking again', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const first = await payments.record(req());
  const second = await payments.record(req());
  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03 / DI-02: concurrent duplicates book once and all get the same payment', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const results = await Promise.all(Array.from({ length: 20 }, () => payments.record(req())));
  assert.equal(ledger.booked.length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results.filter((r) => r.replayed === false).length, 1);
  assert.equal(results.filter((r) => r.replayed === true).length, 19);
});

test('STAB TS-03: retry after a ledger failure books exactly once', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  ledger.failNext = 2;
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const ok = await payments.record(req());
  assert.equal(ok.replayed, false);
  const again = await payments.record(req());
  assert.equal(again.replayed, true);
  assert.equal(bookedFor(ledger, ok.paymentId), 1);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: a duplicate that waits on a failing first call also fails, and a later retry books once', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  ledger.failNext = 1;
  const results = await Promise.allSettled([payments.record(req()), payments.record(req())]);
  assert.deepEqual(results.map((r) => r.status), ['rejected', 'rejected']);
  assert.equal(ledger.booked.length, 0);
  await payments.record(req());
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: after a restart (new instance, same store and ledger) a retry replays', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const first = await createPayments({ store, ledger }).record(req());
  const restarted = createPayments({ store, ledger });
  const replay = await restarted.record(req());
  assert.equal(replay.replayed, true);
  assert.equal(replay.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: after a restart, a key whose earlier attempt failed can be booked once', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  ledger.failNext = 1;
  await assert.rejects(createPayments({ store, ledger }).record(req()));
  const restarted = createPayments({ store, ledger });
  const res = await restarted.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: a second instance finding an unfinished attempt answers IN_DOUBT and never books twice', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  let release;
  ledger.gate = new Promise((r) => { release = r; });
  const a = createPayments({ store, ledger });
  const running = a.record(req());
  // Wait until instance A has saved its pending record and is inside ledger.append.
  while (![...store.data.values()].some((v) => JSON.parse(v).status === 'pending')) {
    await new Promise((r) => setTimeout(r, 1));
  }
  const b = createPayments({ store, ledger });
  await assert.rejects(b.record(req()), (err) => err.code === 'IN_DOUBT' && typeof err.paymentId === 'string');
  release();
  const done = await running;
  assert.equal(done.replayed, false);
  // Once A finished, B replays.
  const replay = await b.record(req());
  assert.equal(replay.replayed, true);
  assert.equal(ledger.booked.length, 1);
});

test('STAB TS-03: a booked payment whose final store write failed still replays in this process', async () => {
  const inner = memoryStore();
  let failBookedWrite = true;
  const store = {
    get: inner.get,
    async set(key, value) {
      if (value.status === 'booked' && failBookedWrite) {
        failBookedWrite = false;
        throw new Error('store down');
      }
      return inner.set(key, value);
    },
  };
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const first = await payments.record(req());
  const second = await payments.record(req());
  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
  // A restarted instance cannot know whether it was booked, so it refuses instead of booking again.
  await assert.rejects(createPayments({ store, ledger }).record(req()), { code: 'IN_DOUBT' });
  assert.equal(ledger.booked.length, 1);
});

test('if saving the intent fails, nothing is booked and a retry books once', async () => {
  const inner = memoryStore();
  let failFirst = true;
  const store = {
    get: inner.get,
    async set(key, value) {
      if (failFirst) { failFirst = false; throw new Error('store down'); }
      return inner.set(key, value);
    },
  };
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  await assert.rejects(payments.record(req()), /store down/);
  assert.equal(ledger.booked.length, 0);
  await payments.record(req());
  assert.equal(ledger.booked.length, 1);
});

test('DI-02: the same key with different content is refused (sequential, concurrent, after restart)', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const [ok, clash] = await Promise.allSettled([payments.record(req()), payments.record(req({ amount: 99 }))]);
  assert.equal(ok.status, 'fulfilled');
  assert.equal(clash.status, 'rejected');
  assert.equal(clash.reason.code, 'IDEMPOTENCY_CONFLICT');
  await assert.rejects(payments.record(req({ orderId: 'order-2' })), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(createPayments({ store, ledger }).record(req({ currency: 'USD' })), { code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(ledger.booked.length, 1);
});

test('different keys book separate payments with different ids', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const [a, b] = await Promise.all([payments.record(req()), payments.record(req({ idempotencyKey: 'k-2' }))]);
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('invalid input is refused with code VALIDATION and books nothing', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const payments = createPayments({ store, ledger });
  const bad = [
    undefined, null, 'x', [],
    req({ idempotencyKey: undefined }), req({ idempotencyKey: '' }), req({ idempotencyKey: '   ' }), req({ idempotencyKey: 5 }),
    req({ idempotencyKey: 'k'.repeat(201) }),
    req({ orderId: undefined }), req({ orderId: '' }), req({ orderId: 7 }),
    req({ amount: 0 }), req({ amount: -1 }), req({ amount: 1.5 }), req({ amount: '100' }),
    req({ amount: NaN }), req({ amount: Infinity }), req({ amount: 2 ** 53 }),
    req({ currency: undefined }), req({ currency: 'vnd' }), req({ currency: 'VN' }), req({ currency: 'VNDX' }),
  ];
  for (const input of bad) {
    await assert.rejects(payments.record(input), (err) => {
      assert.ok(err instanceof Error);
      assert.equal(err.code, 'VALIDATION', `input ${JSON.stringify(input)}`);
      return true;
    });
  }
  assert.equal(ledger.booked.length, 0);
  assert.equal(store.data.size, 0);
});

test('the ledger receives exactly { paymentId, orderId, amount, currency }', async () => {
  const ledger = fakeLedger();
  await createPayments({ store: memoryStore(), ledger }).record({ ...req(), extra: 'ignored' });
  assert.deepEqual(Object.keys(ledger.booked[0]).sort(), ['amount', 'currency', 'orderId', 'paymentId']);
});
