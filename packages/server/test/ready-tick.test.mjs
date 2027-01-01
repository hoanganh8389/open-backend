// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:40 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 — L-345 without Docker: the background readiness tick (READY_TICK_MS) on the shared test
//   database as oc_app. An app readiness check flips healthy ⇄ unhealthy; nobody calls readiness; status().state follows within a few ticks.
//   Also: a check slower than the interval never runs twice at once, no tick after close(), READY_TICK_MS=0 runs nothing. lf11-ready-tick.test.mjs does the same with a real database stop.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const TICK_MS = 300;
process.env.DB_SET_ROLE = 'oc_app';
process.env.READY_TICK_MS = String(TICK_MS);
if (!skip) await csdlMoi('oc_t_ready_tick');
const S = skip ? null : await import('../dist/index.js');
const E = skip ? null : (await import('../../platform/dist/config/env.js')).env;
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return Date.now() - t0; await sleep(25); } return null; };

test('ready tick: state follows an app readiness check with no outside probe; no overlap; close stops it; 0 = off', { skip, timeout: 60_000 }, async (t) => {
  assert.equal(E.READY_TICK_MS, TICK_MS, 'READY_TICK_MS read from env');
  let healthy = true; let running = 0; let most = 0; let runs = 0;
  const check = { name: 'app.flip', level: 'warn', timeoutMs: 5_000, run: async () => { runs++; running++; most = Math.max(most, running); await sleep(TICK_MS * 2); running--; return healthy ? { ok: true } : { ok: false, detail: 'flipped off' }; } };
  const s = await S.createServer({ profile: 'dev', readinessChecks: [check] });
  handles.push(s);
  await s.start({ port: 0, host: '127.0.0.1' });
  assert.equal(s.status().state, 'READY', `READY after start (${JSON.stringify(s.status().checks)})`);

  healthy = false;
  const down = await until(() => s.status().state === 'DEGRADED', 10_000);
  t.diagnostic(`unhealthy: DEGRADED after ${down} ms, nobody asked`);
  assert.ok(down !== null, `follows down without a probe (still ${s.status().state})`);
  healthy = true;
  const up = await until(() => s.status().state === 'READY', 10_000);
  t.diagnostic(`healthy: READY after ${up} ms`);
  assert.ok(up !== null, `and back (still ${s.status().state})`);
  assert.equal(most, 1, `ticks never overlap (most at once: ${most})`);

  await s.close();
  await sleep(TICK_MS * 3); // a check already running when close() was called may finish
  const at = runs; await sleep(TICK_MS * 4);
  assert.equal(runs, at, 'no tick after close()');

  E.READY_TICK_MS = 0;
  try {
    let n = 0;
    const s0 = await S.createServer({ profile: 'dev', readinessChecks: [{ name: 'app.count', level: 'warn', run: async () => { n++; return { ok: true }; } }] });
    handles.push(s0);
    await s0.start({ port: 0, host: '127.0.0.1' });
    const n0 = n; await sleep(TICK_MS * 4);
    assert.equal(n, n0, 'READY_TICK_MS=0: no background readiness');
  } finally { E.READY_TICK_MS = TICK_MS; }
});
