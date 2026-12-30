import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPayments } from './payments.mjs';

// A store over a shared backing Map. A "restart" is a new memoryStore over the same
// backing, like a new process reading the same database. Values go through JSON.
function memoryStore(backing = new Map()) {
  return {
    backing,
    failSet: 0, // number of upcoming set() calls that throw
    async get(key) {
      await tick();
      return backing.has(key) ? JSON.parse(backing.get(key)) : undefined;
    },
    async set(key, value) {
      await tick();
      if (this.failSet > 0) {
        this.failSet -= 1;
        throw new Error('store unavailable');
      }
      backing.set(key, JSON.stringify(value));
    },
  };
}

function memoryLedger() {
  return {
    entries: [],
    failNext: 0, // number of upcoming append() calls that throw without booking
    async append(payment) {
      await tick();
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

test('books one payment and returns it', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const res = await payments.record(req());
  assert.equal(typeof res.paymentId, 'string');
  assert.deepEqual(res, {
    paymentId: res.paymentId,
    orderId: 'order-1',
    amount: 12500,
    currency: 'VND',
    replayed: false,
  });
  assert.deepEqual(ledger.entries, [
    { paymentId: res.paymentId, orderId: 'order-1', amount: 12500, currency: 'VND' },
  ]);
});

test('a retry after success replays without booking again', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const first = await payments.record(req());
  const second = await payments.record(req());
  assert.deepEqual(second, { ...first, replayed: true });
  assert.equal(ledger.entries.length, 1);
});

test('concurrent duplicates book once', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const results = await Promise.all(Array.from({ length: 10 }, () => payments.record(req())));
  assert.equal(ledger.entries.length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
  assert.equal(results.filter((r) => !r.replayed).length, 1);
});

test('concurrent duplicates across two instances on one store book once', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const a = createPayments({ store, ledger });
  const b = createPayments({ store, ledger });
  const results = await Promise.all([a.record(req()), b.record(req()), a.record(req())]);
  assert.equal(ledger.entries.length, 1);
  assert.equal(new Set(results.map((r) => r.paymentId)).size, 1);
});

test('different keys book separate payments', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const [x, y] = await Promise.all([
    payments.record(req({ idempotencyKey: 'a' })),
    payments.record(req({ idempotencyKey: 'b' })),
  ]);
  assert.notEqual(x.paymentId, y.paymentId);
  assert.equal(ledger.entries.length, 2);
});

test('a retry after a ledger failure books once, with the same paymentId', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const store = memoryStore();
  const payments = createPayments({ store, ledger });
  await assert.rejects(payments.record(req()), /ledger unavailable/);
  assert.equal(ledger.entries.length, 0);
  const res = await payments.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
  assert.equal(ledger.entries[0].paymentId, res.paymentId);
  assert.deepEqual(await payments.record(req()), { ...res, replayed: true });
  assert.equal(ledger.entries.length, 1);
});

test('concurrent duplicates of a failing attempt all fail, then a retry books once', async () => {
  const ledger = memoryLedger();
  ledger.failNext = 1;
  const payments = createPayments({ store: memoryStore(), ledger });
  const settled = await Promise.allSettled([payments.record(req()), payments.record(req())]);
  assert.deepEqual(settled.map((s) => s.status), ['rejected', 'rejected']);
  await payments.record(req());
  assert.equal(ledger.entries.length, 1);
});

test('after a restart a booked payment replays', async () => {
  const backing = new Map();
  const ledger = memoryLedger();
  const first = await createPayments({ store: memoryStore(backing), ledger }).record(req());
  const again = await createPayments({ store: memoryStore(backing), ledger }).record(req());
  assert.deepEqual(again, { ...first, replayed: true });
  assert.equal(ledger.entries.length, 1);
});

test('after a restart a failed payment is retried and booked once', async () => {
  const backing = new Map();
  const ledger = memoryLedger();
  ledger.failNext = 1;
  await assert.rejects(createPayments({ store: memoryStore(backing), ledger }).record(req()));
  const res = await createPayments({ store: memoryStore(backing), ledger }).record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('the same key with a different payment is refused', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  await payments.record(req());
  for (const over of [{ amount: 1 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(payments.record(req(over)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  // also while the first one is still running
  const p2 = createPayments({ store: memoryStore(), ledger });
  const running = p2.record(req({ idempotencyKey: 'k2' }));
  await assert.rejects(p2.record(req({ idempotencyKey: 'k2', amount: 1 })), {
    code: 'IDEMPOTENCY_CONFLICT',
  });
  await running;
  assert.equal(ledger.entries.length, 2);
});

test('a crash during booking is not booked twice after a restart', async () => {
  const backing = new Map();
  const ledger = memoryLedger();
  // First run: the ledger books, then the process dies before the result is saved.
  const dying = createPayments({
    store: memoryStore(backing),
    ledger: {
      async append(p) {
        await ledger.append(p);
        return new Promise(() => {}); // never returns: the process is gone
      },
    },
  });
  dying.record(req());
  while (ledger.entries.length === 0) await tick();

  const restarted = createPayments({ store: memoryStore(backing), ledger });
  await assert.rejects(restarted.record(req()), (err) => {
    assert.equal(err.code, 'IN_DOUBT');
    assert.equal(err.paymentId, ledger.entries[0].paymentId);
    return true;
  });
  assert.equal(ledger.entries.length, 1);

  // An operator checks the ledger and settles it; retries then replay.
  await restarted.resolve('key-1', { booked: true });
  const res = await restarted.record(req());
  assert.equal(res.replayed, true);
  assert.equal(res.paymentId, ledger.entries[0].paymentId);
  assert.equal(ledger.entries.length, 1);
});

test('an in-doubt payment settled as not booked is booked by the next retry', async () => {
  const backing = new Map();
  const ledger = memoryLedger();
  const dying = createPayments({
    store: memoryStore(backing),
    ledger: { append: () => new Promise(() => {}) }, // dies before booking
  });
  dying.record(req());
  while (backing.size === 0) await tick();

  const restarted = createPayments({ store: memoryStore(backing), ledger });
  await assert.rejects(restarted.record(req()), { code: 'IN_DOUBT' });
  await restarted.resolve('key-1', { booked: false });
  const res = await restarted.record(req());
  assert.equal(res.replayed, false);
  assert.equal(ledger.entries.length, 1);
});

test('a ledger with has(paymentId) settles in-doubt payments by itself', async () => {
  for (const bookedBeforeCrash of [true, false]) {
    const backing = new Map();
    const ledger = memoryLedger();
    ledger.has = async (id) => ledger.entries.some((e) => e.paymentId === id);
    const dying = createPayments({
      store: memoryStore(backing),
      ledger: {
        async append(p) {
          if (bookedBeforeCrash) await ledger.append(p);
          return new Promise(() => {});
        },
      },
    });
    dying.record(req());
    while (backing.size === 0 || (bookedBeforeCrash && ledger.entries.length === 0)) await tick();

    const res = await createPayments({ store: memoryStore(backing), ledger }).record(req());
    assert.equal(res.replayed, bookedBeforeCrash);
    assert.equal(ledger.entries.length, 1);
  }
});

test('if saving the result fails after booking, retries in the same process do not rebook', async () => {
  const store = memoryStore();
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });
  const original = store.set.bind(store);
  let calls = 0;
  store.set = async (k, v) => {
    calls += 1;
    if (calls === 2) throw new Error('store unavailable'); // the "booked" write
    return original(k, v);
  };
  const first = await payments.record(req());
  assert.equal(first.replayed, false);
  const again = await payments.record(req());
  assert.deepEqual(again, { ...first, replayed: true });
  assert.equal(ledger.entries.length, 1);
  // the retry persisted the booked state, so a restart replays too
  const restarted = createPayments({ store: memoryStore(store.backing), ledger });
  assert.equal((await restarted.record(req())).replayed, true);
  assert.equal(ledger.entries.length, 1);
});

test('if the store is down before booking, nothing is booked', async () => {
  const store = memoryStore();
  store.failSet = 1;
  const ledger = memoryLedger();
  const payments = createPayments({ store, ledger });
  await assert.rejects(payments.record(req()), /store unavailable/);
  assert.equal(ledger.entries.length, 0);
  await payments.record(req());
  assert.equal(ledger.entries.length, 1);
});

test('the ledger gets its own copy of the payment', async () => {
  const ledger = memoryLedger();
  ledger.append = async (p) => {
    ledger.entries.push({ ...p });
    p.amount = 0;
  };
  const res = await createPayments({ store: memoryStore(), ledger }).record(req());
  assert.equal(res.amount, 12500);
});

test('invalid input is refused with code VALIDATION and books nothing', async () => {
  const ledger = memoryLedger();
  const payments = createPayments({ store: memoryStore(), ledger });
  const bad = [
    undefined,
    null,
    'x',
    [],
    req({ idempotencyKey: undefined }),
    req({ idempotencyKey: '' }),
    req({ idempotencyKey: '   ' }),
    req({ idempotencyKey: 42 }),
    req({ idempotencyKey: 'k'.repeat(201) }),
    req({ orderId: '' }),
    req({ orderId: null }),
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
    await assert.rejects(
      payments.record(input),
      (err) => err instanceof Error && err.code === 'VALIDATION',
      `expected VALIDATION for ${JSON.stringify(input)}`,
    );
  }
  assert.equal(ledger.entries.length, 0);
});

test('createPayments refuses a missing store or ledger', () => {
  assert.throws(() => createPayments({ ledger: memoryLedger() }), TypeError);
  assert.throws(() => createPayments({ store: memoryStore() }), TypeError);
  assert.throws(() => createPayments(), TypeError);
});

test('resolve only settles payments that are in doubt', async () => {
  const payments = createPayments({ store: memoryStore(), ledger: memoryLedger() });
  await assert.rejects(payments.resolve('nope', { booked: true }), { code: 'NOT_FOUND' });
  await payments.record(req());
  await assert.rejects(payments.resolve('key-1', { booked: false }), { code: 'NOT_IN_DOUBT' });
  await assert.rejects(payments.resolve('key-1', {}), { code: 'VALIDATION' });
});
