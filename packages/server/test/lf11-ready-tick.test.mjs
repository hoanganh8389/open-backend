// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 — M4 one host: the instance state follows the database with NO outside probe. Slice 8 (L-329) made every readiness
//   check move READY ⇄ DEGRADED, but only when something asked; with no load balancer polling /ready, status().state kept the last answer.
//   READY_TICK_MS (default 30000, 0 = off) runs the same bounded readiness in the background: unref'd, stopped on close, never two at once.
//   Own throwaway container (fixtures/lf11-own-pg.mjs); no Docker or no local postgres image ⇒ SKIP, never PASS. READY_TICK_MS=1000 here.
//   Checked: (1) READY ⇒ the database stops ⇒ nobody calls readiness ⇒ DEGRADED within a few ticks ⇒ the database starts ⇒ READY;
//   (2) an app readiness check slower than the interval never runs twice at once; (3) after close() no tick runs; (4) 0 = off.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ownPg, sleep } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_ready_tick';
const TICK_MS = 1000;
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-rtk', label: 'oc.lf11-ready-tick' });
const { skip } = own;

let url, S, E;
if (!skip) {
  process.env.READY_TICK_MS = String(TICK_MS);
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
  E = (await import('../../platform/dist/config/env.js')).env;
}

const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
const until = async (fn, ms) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (fn()) return Date.now() - t0; await sleep(100); } return null; };

test('LF-11 ready tick: with no outside probe the state follows the database (READY ⇒ DEGRADED ⇒ READY); slow checks never overlap; close stops it; 0 = off', { skip, timeout: 300_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    assert.equal(E.READY_TICK_MS, TICK_MS, 'READY_TICK_MS read from env');
    let running = 0; let most = 0; let runs = 0;
    const slowCheck = { name: 'slow', timeoutMs: 10_000, level: 'warn', run: async () => { runs++; running++; most = Math.max(most, running); await sleep(TICK_MS * 2.5); running--; return { ok: true }; } };
    const s = await S.createServer({ profile: 'dev', readinessChecks: [slowCheck] });
    handles.push(s);
    await s.start({ port: 0, host: '127.0.0.1' });
    assert.equal(s.status().state, 'READY', 'READY after start');

    // (1) nobody calls readiness from here on
    const stop = own.act(['stop', '-t', '30']);
    assert.equal(stop.status, 0, stop.stderr);
    const down = await until(() => s.status().state === 'DEGRADED', 20_000);
    t.diagnostic(`database stopped: DEGRADED after ${down} ms with no outside probe (tick ${TICK_MS} ms)`);
    assert.ok(down !== null, `the state follows the database down without a probe (still ${s.status().state})`);
    const start = own.act(['start']);
    assert.equal(start.status, 0, start.stderr);
    await own.waitAccepting();
    const back = await until(() => s.status().state === 'READY', 30_000);
    t.diagnostic(`database started: READY after ${back} ms`);
    assert.ok(back !== null, `and back up (still ${s.status().state})`);

    // (2) the slow check (2.5 ticks) never ran twice at once
    assert.equal(most, 1, `ticks never overlap (most at once: ${most})`);
    assert.ok(runs >= 2, `the tick ran (${runs})`);

    // (3) close stops it
    await s.close();
    const at = runs; await sleep(TICK_MS * 4);
    assert.equal(runs, at, 'no tick after close()');

    // (4) 0 = off
    E.READY_TICK_MS = 0;
    let runs0 = 0;
    const s0 = await S.createServer({ profile: 'dev', readinessChecks: [{ name: 'count', level: 'warn', run: async () => { runs0++; return { ok: true }; } }] });
    handles.push(s0);
    await s0.start({ port: 0, host: '127.0.0.1' });
    const afterStart = runs0; await sleep(TICK_MS * 3);
    assert.equal(runs0, afterStart, 'READY_TICK_MS=0: no background readiness');
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
