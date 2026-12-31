// [2026-12-31 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 — migration module không được đổi vai (chủ duyệt 2026-12-31, "có gồm cả việc reset role", tìm bởi OB-L1):
//   lõi chạy tệp của module dưới SET LOCAL ROLE mod_<key>_owner; một câu RESET ROLE / SET ROLE / SET SESSION AUTHORIZATION / set_config('role', …) trong tệp ⇒ về vai
//   trình cài (chủ CSDL) và ra khỏi giới hạn quyền của module. Thuần: nhận ra mọi dạng (cả khối DO, SQL động sau EXECUTE, chữ hoa thường lẫn lộn), không nhầm chú thích,
//   chuỗi, cột tên `role` (UPDATE … SET role = …). CSDL thật: tệp module đổi vai ⇒ MODULE_MIGRATION_ROLE_SWITCH (tệp + dòng), không áp tệp nào; migration lõi / app không bị.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_l344_role_switch');
if (url) process.env.DATABASE_URL = url;
const S = await import('../dist/db/migration-safety.js');
const found = (sql) => (S.findRoleSwitchStatements?.(sql) ?? null)?.map((s) => `${s.line}:${s.kind}`);

test('nhận ra mọi câu đổi vai: SET [LOCAL|SESSION] ROLE, RESET ROLE, [RE]SET SESSION AUTHORIZATION, set_config(\'role\' | \'session_authorization\', …)', () => {
  assert.deepEqual(found('RESET ROLE;'), ['1:RESET ROLE']);
  assert.deepEqual(found('SET ROLE postgres;\nSET LOCAL ROLE x;\nSET SESSION ROLE x;\nset role = default;\nSET "role" TO x;'),
    ['1:SET ROLE', '2:SET ROLE', '3:SET ROLE', '4:SET ROLE', '5:SET ROLE']);
  assert.deepEqual(found('SET SESSION AUTHORIZATION DEFAULT;\nRESET SESSION AUTHORIZATION;\nSET LOCAL SESSION AUTHORIZATION x;'),
    ['1:SET SESSION AUTHORIZATION', '2:RESET SESSION AUTHORIZATION', '3:SET SESSION AUTHORIZATION']);
  assert.deepEqual(found("SELECT set_config('role', 'postgres', true);\nSELECT 1, SET_CONFIG ( 'Session_Authorization' , 'x', false);"),
    ['1:set_config role', '2:set_config session_authorization']);
  assert.deepEqual(found('ReSeT rOlE;\ncreate table t (id int);\n  sEt   LoCaL\n  RoLe x;'), ['1:RESET ROLE', '3:SET ROLE'], 'chữ hoa thường lẫn lộn, xuống dòng giữa từ khoá');
});

test('trong khối DO và SQL động sau EXECUTE: vẫn bị tính (dòng của câu / của EXECUTE)', () => {
  assert.deepEqual(found('DO $$\nBEGIN\n  RESET ROLE;\nEND $$;'), ['3:RESET ROLE']);
  assert.deepEqual(found('DO $x$ BEGIN IF true THEN SET ROLE postgres; END IF; END $x$;'), ['1:SET ROLE']);
  assert.deepEqual(found("DO $$ BEGIN\n  PERFORM set_config('role', 'none', true);\nEND $$;"), ['2:set_config role']);
  assert.deepEqual(found("DO $$ BEGIN\n  EXECUTE 'RESET ROLE';\n  EXECUTE format('SET ROLE %I', 'postgres');\nEND $$;"), ['2:RESET ROLE', '3:SET ROLE']);
});

test('không nhầm: chú thích, chuỗi, cột tên role, set_config khác, current_setting(\'role\')', () => {
  const sql = [
    '-- RESET ROLE; SET ROLE x;', '/* SET SESSION AUTHORIZATION x; */',
    "COMMENT ON TABLE a IS 'chạy dưới SET ROLE mod_x_owner, không RESET ROLE';",
    "UPDATE users SET role = 'staff' WHERE role = 'admin';",
    "INSERT INTO m (id, role) VALUES (1, 'a') ON CONFLICT (id) DO UPDATE SET role = EXCLUDED.role;",
    'ALTER TABLE a ADD COLUMN role text;', 'CREATE TABLE r (role text, set_role boolean);',
    "SELECT set_config('bizcity.tenant_scope', 'all', true);", "SELECT current_setting('role');",
    "DO $$ BEGIN RAISE NOTICE 'không RESET ROLE ở đây'; UPDATE t SET role = 'x'; END $$;",
    "DO $$ BEGIN EXECUTE format('UPDATE %I SET role = %L', 't', 'x'); END $$;",
  ].join('\n');
  assert.deepEqual(found(sql), []);
});

test('migration lõi: tệp nào cũng không có câu đổi vai thật (0042 chỉ nhắc trong chú thích); cổng chỉ áp cho module', () => {
  const dir = new URL('../db/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => /^\d{4}_.+\.sql$/.test(x))) assert.deepEqual(found(readFileSync(new URL(f, dir), 'utf8')), [], f);
});

let dir, c;
before(async () => { if (!url) return; c = new pg.Client({ connectionString: url }); await c.connect(); });
after(async () => { await c?.end(); if (dir) rmSync(dir, { recursive: true, force: true }); });
const mk = (files) => {
  dir = mkdtempSync(path.join(tmpdir(), 'l344-'));
  for (const [f, sql] of Object.entries(files)) writeFileSync(path.join(dir, f), sql);
  return dir;
};
// Bảng module hợp lệ (tenant_id + RLS + FORCE + chính sách): moduleTableProblems không chặn.
const GHI = 'CREATE TABLE IF NOT EXISTS ghi (id int, tenant_id bigint, role text);\nALTER TABLE ghi ENABLE ROW LEVEL SECURITY;\nALTER TABLE ghi FORCE ROW LEVEL SECURITY;\nCREATE POLICY ghi_t ON ghi USING (bizcity_tenant_visible(tenant_id));\n';
const appliedOf = async (key) => (await c.query('SELECT name FROM schema_migrations WHERE module = $1 ORDER BY name', [key])).rows.map((r) => r.name);
const hasTable = async (name) => (await c.query('SELECT to_regclass($1) IS NOT NULL AS ok', [name])).rows[0].ok;

test('CSDL thật: tệp module đổi vai ⇒ MODULE_MIGRATION_ROLE_SWITCH (tệp + dòng), không áp tệp nào, không ra khỏi giới hạn', { skip }, async () => {
  const { runModuleMigrations } = await import('../dist/db/module-db.js');
  const cases = [
    ['RESET ROLE', 'RESET ROLE;\nCREATE TABLE public.l344_escape_a (id int);'],
    ['SET ROLE', 'SET LOCAL ROLE NONE;\nCREATE TABLE public.l344_escape_b (id int);'],
    ['SET SESSION AUTHORIZATION', 'SET SESSION AUTHORIZATION DEFAULT;\nCREATE TABLE public.l344_escape_c (id int);'],
    ['set_config role', "DO $ BEGIN PERFORM set_config('role', 'none', true);\n  CREATE TABLE public.l344_escape_d (id int);\nEND $;"],
  ];
  for (const [i, [kind, bad]] of cases.entries()) {
    const key = `l344m${i}`;
    const d = mk({ '0001_tao.sql': GHI, '0002_doi_vai.sql': `SELECT 1;\n${bad}\n` });
    const err = await runModuleMigrations(key, d).then(() => null, (e) => e);
    assert.equal(err?.code, 'MODULE_MIGRATION_ROLE_SWITCH', `${kind}: ${err?.message}`);
    assert.deepEqual(err.files.map((f) => [f.file, f.statements[0].line, f.statements[0].kind]), [['0002_doi_vai.sql', 2, kind]]);
    assert.match(err.message, /0002_doi_vai\.sql.*dòng 2/);
    assert.deepEqual(await appliedOf(key), [], `${kind}: không áp tệp nào, kể cả 0001 đứng trước`);
    assert.equal(await hasTable(`public.l344_escape_${'abcd'[i]}`), false, `${kind}: không có bảng nào ở public`);
  }
});

test('CSDL thật: chữ trong chú thích / chuỗi / cột role không chặn; migration app (runMigrations) không bị cổng này', { skip }, async () => {
  const { runModuleMigrations } = await import('../dist/db/module-db.js');
  const { runMigrations } = await import('../dist/db/migrate.js');
  const d = mk({ '0001_tao.sql': `-- không RESET ROLE\n${GHI}COMMENT ON TABLE ghi IS 'không SET ROLE';\nUPDATE ghi SET role = 'b';` });
  assert.deepEqual(await runModuleMigrations('l344ok', d), ['0001_tao.sql']);
  const a = mk({ '9001_app.sql': 'CREATE TABLE l344_app (id int);\nSET LOCAL ROLE NONE;\nCREATE TABLE l344_app2 (id int);' });
  assert.deepEqual(await runMigrations(() => {}, { sources: [{ name: 'thu', dir: a }] }), ['9001_app.sql']);
});

// [2026-12-31 07:51 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-344 — cổng: tools/kiem-module-doi-vai.mjs (cùng hàm của lõi) chặn trong kiem:truoc-merge; repo hiện ĐẠT
test('cổng kiem-module-doi-vai: trong danh sách chặn (nhóm cần dist), --self-test ĐẠT, repo ĐẠT; lọc bỏ migration lõi và fixtures', async () => {
  const { spawnSync } = await import('node:child_process');
  const { fileURLToPath } = await import('node:url');
  const tool = fileURLToPath(new URL('../../../tools/kiem-module-doi-vai.mjs', import.meta.url));
  for (const a of [['--self-test'], []]) {
    const r = spawnSync(process.execPath, [tool, ...a], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.match(r.stdout, /— ĐẠT/);
  }
  const K = await import(new URL('../../../tools/kiem-module-doi-vai.mjs', import.meta.url).href);
  assert.equal(K.laTepKiem('packages/catalog/migrations/core/0001_x.sql'), true);
  assert.equal(K.laTepKiem('templates/tarball-app/migrations/0001_x.sql'), true);
  assert.equal(K.laTepKiem('packages/platform/db/migrations/0042_x.sql'), false);
  assert.equal(K.laTepKiem('packages/platform/test/fixtures/a/0001_x.sql'), false);
  assert.deepEqual(K.kiem([{ tep: 'm/0001.sql', sql: 'SELECT 1;\nRESET ROLE;' }], S.findRoleSwitchStatements).map((l) => `${l.tep}:${l.dong} ${l.loai}`), ['m/0001.sql:2 RESET ROLE']);
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  for (const t of ['kiem-module-doi-vai', 'kiem-module-doi-vai --self-test']) {
    const m = DANH_SACH.find((x) => x.ten === t);
    assert.ok(m && (m.muc ?? 'chan') === 'chan' && m.nhom === 'sau', JSON.stringify(m));
  }
});
