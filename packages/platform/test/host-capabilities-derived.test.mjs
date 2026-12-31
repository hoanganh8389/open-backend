// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:37 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-335 host-capabilities-derived (PHASE-009 63-apr100 hr-map; owner decision 2026-12-28: derived, not hand-kept) —
//   hostDescription() reported only registered port names as capabilities, so planModules on the REAL nhan-su manifest of open-ketoan refused ten capabilities
//   the core itself provides (data.tenant-tx … notify.inapp): cer-a2-plan-checks hid it by hand-listing CORE. Each core subsystem now registers the capability
//   it provides when it loads (core/capabilities.ts) and hostDescription reads that registry.
//   L-336 — data.read-views degraded all-or-nothing: a host without bizcity_read.ledger_entries / ledger_lines refused nhan-su even when every ledger.* need is
//   declared in `degradation`. Now each missing view is judged on its own: the view's own key, then the capability that provides it (ledger views ⇒ ledger.query),
//   then the old blanket `data.read-views`.
//   Fixture: modules/nhan-su/bizcity.module.json of hoanganh8389/open-ketoan at c043cfcb (copied unchanged).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_host_caps');
// what a host process loads (server / CLI install path): the runtime subsystems, then the description of what is loaded
await import('../dist/core/actions.js');
await import('../dist/core/events.js');
await import('../dist/core/notify.js');
await import('../dist/core/settings.js');
await import('../dist/core/audit.js');
await import('../dist/db/module-db.js');
const L = await import('../dist/core/module-lifecycle.js');
const P = await import('../dist/core/module-plan.js');
const R = await import('../dist/core/read-view-plan.js'); // [2026-12-31 05:00 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-336 lean — readViewProblems ở read-view-plan.ts
const H = await import('../dist/core/host-description.js');
const { db } = await import('../dist/db/client.js');
after(async () => { L.resetModules(); await db.destroy(); });

const real = JSON.parse(readFileSync(new URL('./fixtures/open-ketoan-nhan-su-c043cfc/bizcity.module.json', import.meta.url), 'utf8'));
const LEDGER = ['ledger.submit', 'ledger.cancel', 'ledger.query'];
const CORE_NATIVE = real.requires.capabilities.filter((c) => !LEDGER.includes(c));
// the library is a separate check (F4): give the host the library so this test looks only at capabilities
const lib = new Map([['vn.tham-so-phap-ly', { version: '1.0.0', contentHash: `sha256:${'a'.repeat(64)}` }]]);
const host = () => ({ ...H.hostDescription(), libraries: lib });
const nhanSu = (extra = {}) => ({ manifest: { ...real, ...extra } });
const hrA = { 'ledger.submit': 'hide', 'ledger.cancel': 'hide', 'ledger.query': 'readonly' };

test('L-335: hostDescription lists every core-native capability nhan-su needs (derived from the loaded subsystems), not only port names', () => {
  const caps = new Set(H.hostDescription().capabilities);
  assert.deepEqual(CORE_NATIVE.filter((c) => !caps.has(c)), [], `missing: ${CORE_NATIVE.filter((c) => !caps.has(c)).join(', ')}`);
  assert.ok(!LEDGER.some((c) => caps.has(c)), 'no ledger provider registered ⇒ no ledger.* capability');
});

// [2026-12-31 05:00 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-335 — năng lực phải thật: host không nạp phân hệ action thì không khai actions.*
const capsAfter = (imports) => JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e',
  `${imports.map((f) => `await import(${JSON.stringify(new URL(f, import.meta.url).href)});`).join('')}
   const H = await import(${JSON.stringify(new URL('../dist/core/host-description.js', import.meta.url).href)});
   process.stdout.write(JSON.stringify(H.hostDescription().capabilities));`], { encoding: 'utf8' }));
test('L-335: a host where the actions runtime is not loaded does not claim actions.runtime / actions.idempotency; loading it does', () => {
  const without = capsAfter(['../dist/core/events.js']);
  assert.ok(!without.includes('actions.runtime') && !without.includes('actions.idempotency'), `claimed without the runtime: ${without}`);
  assert.ok(without.includes('events.subscribe'), 'events subsystem loaded ⇒ its capability is listed');
  const withRuntime = capsAfter(['../dist/core/actions-capability.js']);
  assert.ok(withRuntime.includes('actions.runtime') && withRuntime.includes('actions.idempotency'), `runtime loaded but not claimed: ${withRuntime}`);
});

test('L-335: planModules(real nhan-su, host without a ledger port) ⇒ only the three ledger.* needs are missing (HR-A); HR-S keeps its core capabilities', () => {
  const r = P.planModules([nhanSu()], host());
  assert.deepEqual(r.errors.map((e) => /"([^"]+)"/.exec(e)?.[1]).sort(), [...LEDGER].sort(), r.errors.join(' | '));
  assert.ok(r.errors.every((e) => /CAPABILITY_MISSING/.test(e)));
});

test('L-335: HR-A declared in `degradation` ⇒ nhan-su is planned, degraded on ledger.* only', () => {
  const r = P.planModules([nhanSu({ degradation: hrA })], host());
  assert.deepEqual(r.errors, []);
  assert.deepEqual(r.order.map((m) => m.manifest.key), ['nhan-su']);
  assert.deepEqual(r.degraded[0].reasons.map((x) => `${x.need}:${x.mode}`).sort(), ['ledger.cancel:hide', 'ledger.query:readonly', 'ledger.submit:hide']);
});

test('L-336: missing read views are judged one by one — own key, then the providing capability (ledger views ⇒ ledger.query), then data.read-views', () => {
  const m = nhanSu({ degradation: hrA });
  const ledgerViews = ['bizcity_read.ledger_entries', 'bizcity_read.ledger_lines'];
  const a = R.readViewProblems(m, ledgerViews);
  assert.deepEqual(a.errors, []);
  assert.deepEqual(a.degraded.map((x) => `${x.need}:${x.mode}`), ['bizcity_read.ledger_entries:readonly', 'bizcity_read.ledger_lines:readonly']);
  const b = R.readViewProblems(m, ['bizcity_read.branches', ...ledgerViews]);
  assert.equal(b.errors.length, 1); assert.match(b.errors[0], /bizcity_read\.branches.*READ_VIEW_MISSING/);
  const own = R.readViewProblems(nhanSu({ degradation: { 'bizcity_read.partners': 'hide' } }), ['bizcity_read.partners']);
  assert.deepEqual(own.degraded.map((x) => `${x.need}:${x.mode}`), ['bizcity_read.partners:hide']);
  const blanket = R.readViewProblems(nhanSu({ degradation: { 'data.read-views': 'readonly' } }), ['bizcity_read.branches']);
  assert.deepEqual(blanket.errors, []); assert.equal(blanket.degraded[0].need, 'data.read-views', 'the old blanket key still works');
  const none = R.readViewProblems(nhanSu(), ledgerViews);
  assert.equal(none.errors.length, 1); assert.match(none.errors[0], /ledger_entries, bizcity_read\.ledger_lines.*READ_VIEW_MISSING/, 'nothing declared ⇒ the missing views are an error (one line, as before)');
});

test('L-336 on Postgres: host has branches / dimensions / partners but no ledger views ⇒ nhan-su installs degraded on the ledger views (dry run)', { skip }, async () => {
  const owner = new pg.Client({ connectionString: url }); await owner.connect();
  try {
    await owner.query('CREATE SCHEMA IF NOT EXISTS bizcity_read');
    for (const v of ['branches', 'dimensions', 'partners']) await owner.query(`CREATE OR REPLACE VIEW bizcity_read.${v} AS SELECT 1 AS id`);
  } finally { await owner.end(); }
  const r = await L.installModules([nhanSu({ degradation: hrA })], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host: host(), dryRun: true });
  assert.deepEqual(r.errors, [], r.errors.join(' | '));
  assert.deepEqual(r.planned.map((p) => p.key), ['nhan-su']);
  const needs = r.degraded.find((d) => d.key === 'nhan-su').reasons.map((x) => x.need).sort();
  assert.deepEqual(needs, ['bizcity_read.ledger_entries', 'bizcity_read.ledger_lines', 'ledger.cancel', 'ledger.query', 'ledger.submit']);
  const strict = await L.installModules([nhanSu()], { by: 'test', hashOf: L.hashOfIdentity, connectionString: url, host: host(), dryRun: true });
  assert.ok(strict.errors.some((e) => /CAPABILITY_MISSING/.test(e)) && strict.errors.every((e) => !/data\.tenant-tx|notify\.inapp/.test(e)), strict.errors.join(' | '));
});
