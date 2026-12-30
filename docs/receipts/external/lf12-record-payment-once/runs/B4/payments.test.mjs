// Tests for payments.mjs — run with `node --test`.
// Oracle: the fake ledger's own list of booked payments (counted independently of `store`).
// Cases tagged "TS-03" follow trust.idempotency R01; "DI-02" follow trust.effect-uniqueness R01.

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

function fakeLedger({ failTimes = 0, delayMs = 0 } = {}) {
  const booked = [];
  let calls = 0;
  return {
    booked,
    get calls() { return calls; },
    async append(payment) {
      calls += 1;
      if (delayMs) await new Promise((r) => setTimeout(r, delayMs));
      if (failTimes > 0) {
        failTimes -= 1;
        throw new Error('ledger unavailable');
      }
      booked.push(structuredClone(payment));
    },
  };
}

const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'o-1', amount: 12500, currency: 'VND', ...over });

test('books a payment once and returns it with replayed=false', async () => {
  const ledger = fakeLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const res = await p.record(req());
  assert.equal(typeof res.paymentId, 'string');
  assert.deepEqual(res, { paymentId: res.paymentId, orderId: 'o-1', amount: 12500, currency: 'VND', replayed: false });
  assert.deepEqual(ledger.booked, [{ paymentId: res.paymentId, orderId: 'o-1', amount: 12500, currency: 'VND' }]);
});

test('TS-03 sequential retry with the same key replays without booking again', async () => {
  const ledger = fakeLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const first = await p.record(req());
  const second = await p.record(req());
  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('TS-03 concurrent duplicates book exactly once and share one paymentId', async () => {
  const ledger = fakeLedger({ delayMs: 10 });
  const p = createPayments({ store: memoryStore(), ledger });
  const results = await Promise.all(Array.from({ length: 10 }, () => p.record(req())));
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.calls, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
});

test('TS-03 retry after a ledger failure books exactly once, with the same paymentId', async () => {
  const store = memoryStore();
  const ledger = fakeLedger({ failTimes: 1 });
  const p = createPayments({ store, ledger });
  await assert.rejects(p.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const res = await p.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.booked[0].paymentId, res.paymentId);
  const again = await p.record(req());
  assert.equal(again.replayed, true);
  assert.equal(ledger.booked.length, 1);
});

test('TS-03 concurrent duplicates while the first attempt fails: one booking in total', async () => {
  const ledger = fakeLedger({ failTimes: 1, delayMs: 5 });
  const p = createPayments({ store: memoryStore(), ledger });
  const settled = await Promise.allSettled([p.record(req()), p.record(req()), p.record(req())]);
  assert.equal(settled[0].status, 'rejected');
  assert.equal(ledger.booked.length, 1);
  const ok = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
  assert.equal(ok.length, 2);
  assert.equal(new Set(ok.map((r) => r.paymentId)).size, 1);
});

test('TS-03 after a restart (new instance, same store and ledger) a retry replays', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const first = await createPayments({ store, ledger }).record(req());
  const after = await createPayments({ store, ledger }).record(req());
  assert.equal(after.replayed, true);
  assert.equal(after.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('TS-03 after a restart following a ledger failure, a retry books once', async () => {
  const store = memoryStore();
  const ledger = fakeLedger({ failTimes: 1 });
  await assert.rejects(createPayments({ store, ledger }).record(req()));
  const res = await createPayments({ store, ledger }).record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('TS-03 crash after append but before the store is updated: retry refuses (IN_DOUBT), no second booking', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  let writes = 0;
  const flakyStore = {
    get: store.get,
    async set(key, value) {
      writes += 1;
      if (value.status === 'booked') throw new Error('process died'); // simulate crash after the effect
      return store.set(key, value);
    },
  };
  await assert.rejects(createPayments({ store: flakyStore, ledger }).record(req()), /process died/);
  assert.equal(ledger.booked.length, 1);
  await assert.rejects(createPayments({ store, ledger }).record(req()), (e) => e.code === 'IN_DOUBT');
  assert.equal(ledger.booked.length, 1);
  assert.ok(writes >= 2);
});

test('DI-02 same key with a different payload is refused and books nothing new', async () => {
  const ledger = fakeLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  await p.record(req());
  for (const change of [{ amount: 99 }, { orderId: 'o-2' }, { currency: 'USD' }]) {
    await assert.rejects(p.record(req(change)), (e) => e.code === 'IDEMPOTENCY_CONFLICT');
  }
  assert.equal(ledger.booked.length, 1);
});

test('DI-02 different keys book separate payments', async () => {
  const ledger = fakeLedger();
  const p = createPayments({ store: memoryStore(), ledger });
  const a = await p.record(req({ idempotencyKey: 'a' }));
  const b = await p.record(req({ idempotencyKey: 'b' }));
  assert.notEqual(a.paymentId, b.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('invalid input is refused with code VALIDATION and touches neither store nor ledger', async () => {
  const store = memoryStore();
  const ledger = fakeLedger();
  const p = createPayments({ store, ledger });
  const bad = [
    undefined, null, 'x', [],
    req({ idempotencyKey: '' }), req({ idempotencyKey: '   ' }), req({ idempotencyKey: 5 }), req({ idempotencyKey: 'x'.repeat(256) }),
    req({ orderId: '' }), req({ orderId: undefined }),
    req({ amount: 0 }), req({ amount: -1 }), req({ amount: 1.5 }), req({ amount: '100' }),
    req({ amount: NaN }), req({ amount: Infinity }), req({ amount: 2 ** 53 }),
    req({ currency: 'vnd' }), req({ currency: 'VN' }), req({ currency: undefined }),
  ];
  for (const input of bad) {
    await assert.rejects(p.record(input), (e) => e instanceof Error && e.code === 'VALIDATION', `accepted ${JSON.stringify(input)}`);
  }
  assert.equal(store.data.size, 0);
  assert.equal(ledger.calls, 0);
});
