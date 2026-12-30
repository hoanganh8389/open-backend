import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// Shared in-memory store with async boundaries and JSON round-trips, like a real remote store.
function memoryStore() {
  const data = new Map();
  const tick = () => new Promise((r) => setImmediate(r));
  return {
    data,
    async get(k) { await tick(); return data.has(k) ? JSON.parse(data.get(k)) : undefined; },
    async set(k, v) { await tick(); data.set(k, JSON.stringify(v)); },
    async setIfAbsent(k, v) {
      await tick();
      if (data.has(k)) return false;
      data.set(k, JSON.stringify(v));
      return true;
    },
    async delete(k) { await tick(); data.delete(k); },
  };
}

function memoryLedger({ delayMs = 0 } = {}) {
  const booked = [];
  let failNext = 0;
  return {
    booked,
    failTimes(n) { failNext = n; },
    async append(payment) {
      await new Promise((r) => setTimeout(r, delayMs));
      if (failNext > 0) { failNext -= 1; throw new Error('ledger unavailable'); }
      booked.push({ ...payment });
    },
  };
}

const req = (over = {}) => ({ idempotencyKey: 'k-1', orderId: 'o-1', amount: 150000, currency: 'VND', ...over });
const fast = { pollIntervalMs: 2 };

test('books a payment once and returns it', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger }, fast);
  const res = await p.record(req());
  assert.equal(res.replayed, false);
  assert.equal(res.orderId, 'o-1');
  assert.equal(res.amount, 150000);
  assert.equal(res.currency, 'VND');
  assert.equal(typeof res.paymentId, 'string');
  assert.deepEqual(ledger.booked, [{ paymentId: res.paymentId, orderId: 'o-1', amount: 150000, currency: 'VND' }]);
});

test('a retry after completion is replayed, not booked again', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger }, fast);
  const first = await p.record(req());
  const second = await p.record(req());
  assert.equal(ledger.booked.length, 1);
  assert.equal(second.replayed, true);
  assert.equal(second.paymentId, first.paymentId);
});

test('concurrent duplicates on two servers book exactly once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger({ delayMs: 20 });
  const a = createPayments({ store, ledger }, fast);
  const b = createPayments({ store, ledger }, fast);
  const results = await Promise.all(
    Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).record(req())),
  );
  assert.equal(ledger.booked.length, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
  assert.ok(results.every((r) => r.paymentId === ledger.booked[0].paymentId));
});

test('different keys are booked separately', async () => {
  const store = memoryStore();
  const ledger = memoryLedger({ delayMs: 5 });
  const a = createPayments({ store, ledger }, fast);
  const b = createPayments({ store, ledger }, fast);
  await Promise.all([a.record(req({ idempotencyKey: 'x' })), b.record(req({ idempotencyKey: 'y' }))]);
  assert.equal(ledger.booked.length, 2);
  assert.notEqual(ledger.booked[0].paymentId, ledger.booked[1].paymentId);
});

test('after a ledger failure the retry books it, once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const p = createPayments({ store, ledger }, fast);
  ledger.failTimes(1);
  await assert.rejects(p.record(req()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);
  const res = await p.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.booked.length, 1);
  assert.equal((await p.record(req())).replayed, true);
  assert.equal(ledger.booked.length, 1);
});

test('a duplicate waiting on a failing first call takes over and books once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger({ delayMs: 15 });
  const a = createPayments({ store, ledger }, fast);
  const b = createPayments({ store, ledger }, fast);
  ledger.failTimes(1);
  const [ra, rb] = await Promise.allSettled([a.record(req()), b.record(req())]);
  assert.equal(ra.status, 'rejected');
  assert.equal(rb.status, 'fulfilled');
  assert.equal(rb.value.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('a restarted server replays a completed payment', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const first = await createPayments({ store, ledger }, fast).record(req());
  const restarted = createPayments({ store, ledger }, fast);
  const again = await restarted.record(req());
  assert.equal(again.replayed, true);
  assert.equal(again.paymentId, first.paymentId);
  assert.equal(ledger.booked.length, 1);
});

test('a crash mid-booking is never re-booked: IN_PROGRESS, then IN_DOUBT', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  let clock = 1_000;
  const now = () => clock;
  // Simulate a server that claimed the key and died before recording the outcome.
  const crashed = createPayments({ store, ledger: { append: () => new Promise(() => {}) } }, { now });
  crashed.record(req()); // never settles
  await new Promise((r) => setTimeout(r, 10));

  const other = createPayments({ store, ledger }, { now, waitTimeoutMs: 0, pollIntervalMs: 1, inDoubtAfterMs: 60_000 });
  await assert.rejects(other.record(req()), { code: 'IN_PROGRESS' });
  clock += 60_000;
  const err = await other.record(req()).catch((e) => e);
  assert.equal(err.code, 'IN_DOUBT');
  assert.equal(typeof err.paymentId, 'string');
  assert.equal(ledger.booked.length, 0);
});

test('reusing a key for a different payment is refused', async () => {
  const ledger = memoryLedger();
  const p = createPayments({ store: memoryStore(), ledger }, fast);
  await p.record(req());
  await assert.rejects(p.record(req({ amount: 1 })), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(p.record(req({ orderId: 'o-2' })), { code: 'IDEMPOTENCY_CONFLICT' });
  await assert.rejects(p.record(req({ currency: 'USD' })), { code: 'IDEMPOTENCY_CONFLICT' });
  assert.equal(ledger.booked.length, 1);
});

test('invalid input is refused with code VALIDATION and nothing is booked', async () => {
  const ledger = memoryLedger();
  const store = memoryStore();
  const p = createPayments({ store, ledger }, fast);
  const bad = [
    undefined, null, 'x', [],
    req({ idempotencyKey: undefined }), req({ idempotencyKey: '' }), req({ idempotencyKey: '  ' }), req({ idempotencyKey: 5 }),
    req({ orderId: undefined }), req({ orderId: '' }), req({ orderId: 7 }),
    req({ amount: 0 }), req({ amount: -1 }), req({ amount: 1.5 }), req({ amount: '100' }),
    req({ amount: NaN }), req({ amount: Infinity }), req({ amount: 2 ** 53 }),
    req({ currency: undefined }), req({ currency: 'vnd' }), req({ currency: 'VNDX' }), req({ currency: 704 }),
  ];
  for (const input of bad) {
    await assert.rejects(p.record(input), (err) => err instanceof Error && err.code === 'VALIDATION', `input ${JSON.stringify(input)}`);
  }
  assert.equal(ledger.booked.length, 0);
  assert.equal(store.data.size, 0);
});

test('createPayments refuses missing dependencies', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), { code: 'VALIDATION' });
  assert.throws(() => createPayments({ store: memoryStore() }), { code: 'VALIDATION' });
});
