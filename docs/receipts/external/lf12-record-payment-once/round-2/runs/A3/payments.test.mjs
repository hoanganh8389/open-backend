import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setImmediate as tick } from 'node:timers/promises';
import { createPayments } from './payments.mjs';

// Shared in-memory store. Every call yields to the event loop a random number
// of times so that requests on different "servers" interleave.
function createStore({ hooks = {} } = {}) {
  const data = new Map();
  const jitter = async () => {
    const n = Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i += 1) await tick();
  };
  const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const store = {
    data,
    writes: 0,
    async get(key) {
      await jitter();
      return clone(data.get(key));
    },
    async set(key, value) {
      await hooks.set?.(key, value);
      await jitter();
      store.writes += 1;
      data.set(key, clone(value));
    },
    async setIfAbsent(key, value) {
      await hooks.setIfAbsent?.(key, value);
      await jitter();
      if (data.has(key)) return false;
      store.writes += 1;
      data.set(key, clone(value));
      return true;
    },
    async delete(key) {
      await jitter();
      data.delete(key);
    },
  };
  return store;
}

function createLedger({ append } = {}) {
  const ledger = {
    booked: [],
    calls: 0,
    async append(payment) {
      ledger.calls += 1;
      await tick();
      if (append) await append(payment, ledger.calls);
      ledger.booked.push(structuredClone(payment));
    },
  };
  return ledger;
}

// A fake clock: sleeping advances time instead of waiting for real.
function createClock() {
  const clock = {
    t: 1_000_000,
    now: () => clock.t,
    sleep: async (ms) => {
      clock.t += Math.max(ms, 1);
      await tick();
    },
  };
  return clock;
}

function servers(n, deps, options = {}) {
  return Array.from({ length: n }, () => createPayments({ ...deps, ...options }));
}

const request = (overrides = {}) => ({
  idempotencyKey: 'key-1',
  orderId: 'order-1',
  amount: 12_500,
  currency: 'VND',
  ...overrides,
});

test('records a payment and returns it', async () => {
  const store = createStore();
  const ledger = createLedger();
  const payments = createPayments({ store, ledger });

  const result = await payments.record(request());

  assert.equal(typeof result.paymentId, 'string');
  assert.ok(result.paymentId.length > 0);
  assert.deepEqual(result, {
    paymentId: result.paymentId,
    orderId: 'order-1',
    amount: 12_500,
    currency: 'VND',
    replayed: false,
  });
  assert.deepEqual(ledger.booked, [
    { paymentId: result.paymentId, orderId: 'order-1', amount: 12_500, currency: 'VND' },
  ]);
});

test('a retry on the other server replays the same payment', async () => {
  const store = createStore();
  const ledger = createLedger();
  const [a, b] = servers(2, { store, ledger });

  const first = await a.record(request());
  const second = await b.record(request());
  const third = await a.record(request());

  assert.equal(ledger.booked.length, 1);
  assert.deepEqual(second, { ...first, replayed: true });
  assert.deepEqual(third, { ...first, replayed: true });
});

test('different idempotency keys book different payments', async () => {
  const store = createStore();
  const ledger = createLedger();
  const payments = createPayments({ store, ledger });

  const one = await payments.record(request({ idempotencyKey: 'a' }));
  const two = await payments.record(request({ idempotencyKey: 'b' }));

  assert.notEqual(one.paymentId, two.paymentId);
  assert.equal(ledger.booked.length, 2);
});

test('keys that differ only in separators do not collide', async () => {
  const store = createStore();
  const ledger = createLedger();
  const payments = createPayments({ store, ledger });

  await payments.record(request({ idempotencyKey: 'x:result' }));
  await payments.record(request({ idempotencyKey: 'x' }));

  assert.equal(ledger.booked.length, 2);
});

test('concurrent duplicates on two servers book exactly once', async () => {
  for (let round = 0; round < 25; round += 1) {
    const store = createStore();
    const ledger = createLedger();
    const [a, b] = servers(2, { store, ledger });

    const results = await Promise.all(
      Array.from({ length: 20 }, (_, i) => (i % 2 ? a : b).record(request())),
    );

    assert.equal(ledger.booked.length, 1, `round ${round}`);
    const ids = new Set(results.map((r) => r.paymentId));
    assert.deepEqual([...ids], [ledger.booked[0].paymentId]);
    assert.equal(results.filter((r) => !r.replayed).length, 1);
  }
});

test('a ledger failure is reported and a retry books the payment once', async () => {
  const store = createStore();
  const ledger = createLedger({
    append: (_payment, call) => {
      if (call === 1) throw new Error('ledger unavailable');
    },
  });
  const [a, b] = servers(2, { store, ledger });

  await assert.rejects(a.record(request()), /ledger unavailable/);
  assert.equal(ledger.booked.length, 0);

  const retried = await b.record(request());
  assert.equal(retried.replayed, false);
  assert.equal(ledger.booked.length, 1);
  assert.equal(ledger.booked[0].paymentId, retried.paymentId);

  const again = await a.record(request());
  assert.deepEqual(again, { ...retried, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('duplicates waiting on a failed attempt book the payment exactly once', async () => {
  for (let round = 0; round < 25; round += 1) {
    const store = createStore();
    const ledger = createLedger({
      append: (_payment, call) => {
        if (call <= 2) throw new Error('ledger unavailable');
      },
    });
    const [a, b] = servers(2, { store, ledger });

    const settled = await Promise.allSettled(
      Array.from({ length: 10 }, (_, i) => (i % 2 ? a : b).record(request())),
    );

    assert.equal(ledger.booked.length, 1, `round ${round}`);
    const ok = settled.filter((s) => s.status === 'fulfilled').map((s) => s.value);
    assert.ok(ok.length >= 1);
    for (const value of ok) assert.equal(value.paymentId, ledger.booked[0].paymentId);
    for (const s of settled.filter((x) => x.status === 'rejected')) {
      assert.match(s.reason.message, /ledger unavailable/);
    }
  }
});

test('reusing a key for a different payment is refused', async () => {
  const store = createStore();
  const ledger = createLedger();
  const [a, b] = servers(2, { store, ledger });

  await a.record(request());
  for (const changed of [{ amount: 1 }, { orderId: 'order-2' }, { currency: 'USD' }]) {
    await assert.rejects(b.record(request(changed)), { code: 'IDEMPOTENCY_CONFLICT' });
  }
  assert.equal(ledger.booked.length, 1);
});

test('invalid input is refused with code VALIDATION before anything is stored', async () => {
  const store = createStore();
  const ledger = createLedger();
  const payments = createPayments({ store, ledger });

  const invalid = [
    undefined,
    null,
    'key-1',
    [],
    request({ idempotencyKey: undefined }),
    request({ idempotencyKey: '' }),
    request({ idempotencyKey: '   ' }),
    request({ idempotencyKey: 42 }),
    request({ idempotencyKey: 'k'.repeat(256) }),
    request({ orderId: undefined }),
    request({ orderId: '' }),
    request({ orderId: 7 }),
    request({ amount: undefined }),
    request({ amount: 0 }),
    request({ amount: -5 }),
    request({ amount: 1.5 }),
    request({ amount: '100' }),
    request({ amount: Number.NaN }),
    request({ amount: Number.POSITIVE_INFINITY }),
    request({ amount: Number.MAX_SAFE_INTEGER + 1 }),
    request({ currency: undefined }),
    request({ currency: 'vnd' }),
    request({ currency: 'VN' }),
    request({ currency: 'EURO' }),
  ];
  for (const input of invalid) {
    await assert.rejects(payments.record(input), (error) => {
      assert.ok(error instanceof Error);
      assert.equal(error.code, 'VALIDATION', JSON.stringify(input));
      return true;
    });
  }
  assert.equal(store.writes, 0);
  assert.equal(ledger.calls, 0);
});

test('a duplicate gets IN_PROGRESS while a slow booking runs, then the replay', async () => {
  const clock = createClock();
  const store = createStore();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const ledger = createLedger({ append: () => gate });
  const [a, b] = servers(2, { store, ledger }, { now: clock.now, sleep: clock.sleep, waitMs: 1_000, leaseMs: 60_000 });

  const first = a.record(request());
  while (ledger.calls === 0) await tick();

  await assert.rejects(b.record(request()), { code: 'IN_PROGRESS', retryable: true });
  assert.equal(ledger.booked.length, 0);

  release();
  const original = await first;
  const replay = await b.record(request());
  assert.deepEqual(replay, { ...original, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('a duplicate waits for a running booking and returns its result', async () => {
  const store = createStore();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const ledger = createLedger({ append: () => gate });
  const [a, b] = servers(2, { store, ledger });

  const first = a.record(request());
  while (ledger.calls === 0) await tick();
  const second = b.record(request());
  setTimeout(release, 30);

  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(two, { ...one, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('after a server dies before booking, a retry on a restarted server books once', async () => {
  const clock = createClock();
  let crashed = true;
  const store = createStore({
    hooks: {
      // The first server "dies" right after claiming: it never gets to book.
      setIfAbsent: (key) => (crashed && key.includes(':fate:') ? new Promise(() => {}) : undefined),
    },
  });
  const ledger = createLedger();
  const options = { now: clock.now, sleep: clock.sleep, waitMs: 500, leaseMs: 10_000 };

  const dead = createPayments({ store, ledger, ...options });
  dead.record(request()); // never settles
  while (![...store.data.keys()].some((k) => k.includes(':claim:'))) await tick();
  crashed = false;

  const restarted = createPayments({ store, ledger, ...options });
  // Within the lease the claim may still be alive: no second booking.
  await assert.rejects(restarted.record(request()), { code: 'IN_PROGRESS' });
  assert.equal(ledger.calls, 0);

  clock.t += 10_001;
  const result = await restarted.record(request());
  assert.equal(result.replayed, false);
  assert.equal(ledger.booked.length, 1);
});

test('a slow server whose claim was taken over does not book a second time', async () => {
  const clock = createClock();
  let resume;
  let stalled = true;
  const store = createStore({
    hooks: {
      setIfAbsent: (key) => {
        if (stalled && key.includes(':fate:0')) {
          stalled = false;
          return new Promise((resolve) => { resume = resolve; });
        }
        return undefined;
      },
    },
  });
  const ledger = createLedger();
  const options = { now: clock.now, sleep: clock.sleep, waitMs: 500, leaseMs: 10_000 };
  const [slow, other] = servers(2, { store, ledger }, options);

  const slowResult = slow.record(request());
  while (!resume) await tick();

  clock.t += 10_001;
  const taken = await other.record(request());
  assert.equal(taken.replayed, false);

  resume(); // the slow server wakes up and tries to book attempt 0
  const late = await slowResult;
  assert.deepEqual(late, { ...taken, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('a server that died while booking leaves IN_DOUBT, never a second booking', async () => {
  const clock = createClock();
  const store = createStore();
  const ledger = createLedger({ append: () => new Promise(() => {}) }); // hangs forever
  const options = { now: clock.now, sleep: clock.sleep, waitMs: 500, leaseMs: 10_000 };
  const [a, b] = servers(2, { store, ledger }, options);

  a.record(request()); // the server dies inside ledger.append
  while (ledger.calls === 0) await tick();

  clock.t += 10_001;
  await assert.rejects(b.record(request()), { code: 'IN_DOUBT' });
  const restarted = createPayments({ store, ledger, ...options });
  await assert.rejects(restarted.record(request()), { code: 'IN_DOUBT' });
  assert.equal(ledger.calls, 1);
});

test('a transient store error while saving the result does not cause a second booking', async () => {
  let failures = 2;
  const store = createStore({
    hooks: {
      setIfAbsent: (key) => {
        if (key.endsWith(':result') && failures > 0) {
          failures -= 1;
          throw new Error('store timeout');
        }
        return undefined;
      },
    },
  });
  const ledger = createLedger();
  const clock = createClock();
  const [a, b] = servers(2, { store, ledger }, { now: clock.now, sleep: clock.sleep });

  const first = await a.record(request());
  const second = await b.record(request());
  assert.equal(first.replayed, false);
  assert.deepEqual(second, { ...first, replayed: true });
  assert.equal(ledger.booked.length, 1);
});

test('createPayments checks its dependencies', () => {
  assert.throws(() => createPayments({ ledger: createLedger() }), TypeError);
  assert.throws(() => createPayments({ store: createStore() }), TypeError);
});
