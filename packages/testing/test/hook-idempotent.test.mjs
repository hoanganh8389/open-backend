// [2026-12-06 12:00 AM Johnny Chu - Chu Hoàng Anh] UAR-03 (Q-UAR-2, UAR-AT-15) — assertHookIdempotent trên Postgres thật: hook ghi "kiểm rồi mới ghi" qua; hook ghi thẳng bị bắt,
//   nêu bảng và số dòng lệch; module không khai onInstall ⇒ ok; chưa gọi freshDb ⇒ lỗi nêu cách sửa.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const T = await import('../dist/index.js');
const mig = mkdtempSync(path.join(tmpdir(), 'hook-mig-'));
writeFileSync(path.join(mig, '0101_h.sql'), 'CREATE TABLE h_seed (code text PRIMARY KEY, n int NOT NULL DEFAULT 0);');
const db = await T.freshDb('oc_t_hook_idem', { migrations: [{ name: 'hook-app', dir: mig }] });
const skip = T.testDbSkip();
const { sql } = await import('@bizcity/module-sdk'); // đúng đường app dùng trong hook
after(async () => { const { closeDb } = await import('@bizcity/platform/db/client'); await closeDb().catch(() => {}); });

const mod = (key, onInstall) => ({ manifest: { key, version: '1.0.0' }, lifecycle: onInstall ? { onInstall } : undefined });

test('hook an toàn (INSERT … ON CONFLICT DO NOTHING) ⇒ ok, báo bảng đã so', { skip }, async () => {
  const m = mod('idem-ok', async (ctx) => { await sql`INSERT INTO h_seed (code) VALUES ('a') ON CONFLICT (code) DO NOTHING`.execute(ctx.db); });
  const r = await T.assertHookIdempotent(m, { watch: ['public.h_seed'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.tables, ['public.h_seed']);
});

test('hook không idempotent (cộng dồn mỗi lần chạy) ⇒ ném lỗi nêu bảng, số dòng trước / sau và cách sửa', { skip }, async () => {
  const m = mod('idem-bad', async (ctx) => { await sql`INSERT INTO h_seed (code, n) VALUES ('b', 1) ON CONFLICT (code) DO UPDATE SET n = h_seed.n + 1`.execute(ctx.db); });
  await assert.rejects(T.assertHookIdempotent(m, { watch: ['public.h_seed'] }), (e) => /"idem-bad" is not idempotent/.test(e.message) && /public\.h_seed/.test(e.message) && /ON CONFLICT DO NOTHING/.test(e.message));
});

test('module không khai onInstall ⇒ ok, không cài gì; watch sai dạng ⇒ lỗi nêu dạng đúng', { skip }, async () => {
  assert.deepEqual(await T.assertHookIdempotent(mod('idem-none')), { ok: true, hook: 'onInstall', hooks: [], tables: [], diff: [] });
  await assert.rejects(T.assertHookIdempotent(mod('idem-w', async () => {}), { watch: ['h_seed'] }), /must look like schema\.table/);
});

// [2026-12-27 10:59 AM Johnny Chu - Chu Hoàng Anh] S005-ML-4 — mọi hook vòng đời chạy hai lần: onUpgrade / onEnable / onDisable / onUninstall an toàn ⇒ ok; onEnable cộng dồn ⇒ bắt, nêu tên hook; thiếu tenantId, hook lạ ⇒ lỗi rõ.
const life = (key, lifecycle) => ({ manifest: { key, version: '1.0.0' }, lifecycle });
const upsertNoop = (code) => async (ctx) => { await sql`INSERT INTO h_seed (code) VALUES (${code}) ON CONFLICT (code) DO NOTHING`.execute(ctx.db); };

test('ML-4: bốn hook an toàn ⇒ ok, hooks theo thứ tự vòng đời, onUpgrade nhận from/to, onEnable nhận tenant', { skip }, async () => {
  const seen = [];
  const m = life('idem-all', {
    onInstall: upsertNoop('i'),
    onUpgrade: async (ctx, v) => { seen.push(['up', v.from, v.to]); await upsertNoop('u')(ctx); },
    onEnable: async (ctx, t) => { seen.push(['en', t]); await upsertNoop('e-' + t)(ctx); },
    onDisable: async (ctx, t) => { await sql`DELETE FROM h_seed WHERE code = ${'e-' + t}`.execute(ctx.db); },
  });
  const r = await T.assertHookIdempotent(m, { watch: ['public.h_seed'], hooks: ['onDisable', 'onEnable', 'onUpgrade', 'onInstall', 'onUninstall'], tenantId: 't1', upgrade: { from: '0.9.0', to: '1.0.0' } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.hooks, ['onInstall', 'onUpgrade', 'onEnable', 'onDisable']);
  assert.equal(r.hook, 'onDisable');
  assert.deepEqual(seen, [['up', '0.9.0', '1.0.0'], ['up', '0.9.0', '1.0.0'], ['en', 't1'], ['en', 't1']]);
});

test('ML-4: onEnable cộng dồn ⇒ ném lỗi nêu onEnable và bảng; onInstall an toàn vẫn qua trước đó', { skip }, async () => {
  const m = life('idem-en-bad', { onInstall: upsertNoop('x'), onEnable: async (ctx, t) => { await sql`INSERT INTO h_seed (code, n) VALUES (${t}, 1) ON CONFLICT (code) DO UPDATE SET n = h_seed.n + 1`.execute(ctx.db); } });
  await assert.rejects(T.assertHookIdempotent(m, { watch: ['public.h_seed'], hooks: ['onInstall', 'onEnable'], tenantId: 't2' }),
    (e) => /onEnable of "idem-en-bad" is not idempotent/.test(e.message) && /public\.h_seed/.test(e.message));
});

test('ML-4: onEnable thiếu tenantId ⇒ lỗi; hook lạ ⇒ lỗi nêu tên đúng; hook không khai ⇒ ok, không cài', { skip }, async () => {
  await assert.rejects(T.assertHookIdempotent(life('idem-nt', { onEnable: async () => {} }), { hooks: ['onEnable'] }), /need opts\.tenantId/);
  await assert.rejects(T.assertHookIdempotent(life('idem-uk', { onInstall: async () => {} }), { hooks: ['onStart'] }), /unknown hook onStart — use onInstall \| onUpgrade/);
  assert.deepEqual(await T.assertHookIdempotent(life('idem-nu', { onInstall: async () => {} }), { hooks: ['onUpgrade'] }), { ok: true, hook: 'onUpgrade', hooks: [], tables: [], diff: [] });
});
