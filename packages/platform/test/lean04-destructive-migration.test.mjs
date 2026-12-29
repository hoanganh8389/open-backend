// [2026-12-29 11:39 AM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 (L-272) — cổng M2 LEAN-04: thay đổi collection ra migration đã duyệt; triển khai không bao giờ âm thầm chạy DDL xoá dữ liệu.
//   Thuần: nhận ra DROP TABLE / DROP COLUMN (cả dạng ngắn) / TRUNCATE / DROP SCHEMA, kể cả trong khối DO; không nhầm DROP POLICY / INDEX / TRIGGER / CONSTRAINT / DEFAULT,
//   REVOKE TRUNCATE, trigger BEFORE TRUNCATE, chuỗi, chú thích, bảng TEMP cùng tệp. Danh sách 12 tệp open-ketoan (quyết định của chủ 2026-12-29, phương án b): đúng dấu vân
//   ⇒ miễn; sửa một ký tự ⇒ hết miễn. CSDL thật: tệp có DROP TABLE / DROP COLUMN / TRUNCATE không dấu duyệt ⇒ MIGRATION_DESTRUCTIVE_UNREVIEWED, KHÔNG áp tệp nào (cả tệp sạch
//   đứng trước), bảng còn nguyên; có dấu ⇒ áp, lý do vào nhật ký; module cũng bị chặn như vậy.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, readdirSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_lean04_destructive');
if (url) process.env.DATABASE_URL = url;
const S = await import('../dist/db/migration-safety.js');
const { runMigrations, migrationChecksum } = await import('../dist/db/migrate.js');
const FIX = new URL('./fixtures/lean04-open-ketoan-b871c79/', import.meta.url);
const kinds = (sql) => S.findDestructiveStatements(sql).map((s) => `${s.line}:${s.kind}`);

test('nhận ra lệnh xoá dữ liệu: DROP TABLE / SCHEMA, TRUNCATE, ALTER TABLE … DROP [COLUMN] (cả nhiều hành động), trong khối DO', () => {
  assert.deepEqual(kinds('DROP TABLE a;\nTRUNCATE b, c;\nDROP SCHEMA s CASCADE;\nDROP DATABASE d;'), ['1:DROP TABLE', '2:TRUNCATE', '3:DROP SCHEMA', '4:DROP DATABASE']);
  assert.deepEqual(kinds('ALTER TABLE a DROP COLUMN x;\nALTER TABLE b ADD COLUMN y int, DROP z;\nALTER TABLE IF EXISTS c DROP COLUMN IF EXISTS "W";'), ['1:DROP COLUMN', '2:DROP COLUMN', '3:DROP COLUMN']);
  assert.deepEqual(kinds('DO $$ BEGIN\n  IF true THEN DROP TABLE x; END IF;\nEND $$;'), ['2:DROP TABLE']);
  assert.deepEqual(kinds('create table t (id int);\ndrop table t;'), ['2:DROP TABLE'], 'chữ thường cũng bắt');
});

test('không nhầm: bỏ chính sách / chỉ mục / trigger / ràng buộc / mặc định / NOT NULL, REVOKE TRUNCATE, trigger BEFORE TRUNCATE, chuỗi, chú thích, bảng TEMP cùng tệp', () => {
  const sql = [
    'DROP POLICY IF EXISTS p ON a;', 'DROP INDEX IF EXISTS i;', 'DROP TRIGGER t ON a;', 'DROP FUNCTION f();', 'DROP VIEW v;',
    'ALTER TABLE a DROP CONSTRAINT c, ALTER COLUMN x DROP DEFAULT, ALTER COLUMN y DROP NOT NULL, ALTER COLUMN z DROP IDENTITY IF EXISTS;',
    'REVOKE DELETE, TRUNCATE ON a FROM app;', 'CREATE TRIGGER a_no_truncate BEFORE TRUNCATE ON a FOR EACH STATEMENT EXECUTE FUNCTION f();',
    "COMMENT ON TABLE a IS 'không DROP TABLE; không TRUNCATE';", '-- DROP TABLE a;', '/* TRUNCATE a; */',
    "DO $ BEGIN RAISE EXCEPTION 'Không TRUNCATE %', 'a'; EXECUTE format('DROP POLICY IF EXISTS p ON %I', 'x'); EXECUTE format('ALTER TABLE %I DROP CONSTRAINT IF EXISTS %I', 'a', 'c'); END $;",
    'CREATE TEMP TABLE _k (id int) ON COMMIT DROP;', 'DROP TABLE IF EXISTS _k;', 'CREATE TEMPORARY TABLE _m AS SELECT 1;', 'DROP TABLE _k, _m;',
  ].join('\n');
  assert.deepEqual(S.findDestructiveStatements(sql), []);
  assert.deepEqual(kinds('CREATE TEMP TABLE _k (id int);\nDROP TABLE _k, real_table;'), ['2:DROP TABLE'], 'trộn bảng TEMP với bảng thật ⇒ vẫn chặn');
});

// [2026-12-29 12:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — SQL động: chỉ chuỗi literal trong biểu thức sau EXECUTE, cùng luật
test('SQL động: chuỗi literal sau EXECUTE có lệnh xoá dữ liệu ⇒ bị tính (dòng của EXECUTE); EXECUTE FUNCTION / chuỗi bỏ policy, ràng buộc ⇒ không', () => {
  const dyn = [
    "DO $ DECLARE t text := 'x'; BEGIN",
    "  EXECUTE format('DROP TABLE %I', t);",
    "  EXECUTE 'TRUNCATE ' || t;",
    "  EXECUTE format('ALTER TABLE %I DROP COLUMN %I', t, 'c');",
    "  EXECUTE 'ALTER TABLE ' || quote_ident(t) || ' DROP old_col';",
    'END $;',
  ].join('\n');
  assert.deepEqual(kinds(dyn), ['2:DROP TABLE', '3:TRUNCATE', '4:DROP COLUMN', '5:DROP COLUMN']);
  assert.equal(S.reviewMigrationSql(dyn).status, 'unreviewed');
  const ok = [
    'CREATE TRIGGER a_no_truncate BEFORE TRUNCATE ON a FOR EACH STATEMENT EXECUTE FUNCTION f();',
    'CREATE TRIGGER b BEFORE UPDATE ON a FOR EACH ROW EXECUTE PROCEDURE g();',
    "DO $ BEGIN EXECUTE format('DROP TRIGGER IF EXISTS %I ON %I', 'a', 'b'); EXECUTE 'SELECT 1'; END $;",
  ].join('\n');
  assert.deepEqual(S.findDestructiveStatements(ok), []);
});

test('dấu duyệt: có lý do ≥ 10 ký tự ⇒ reviewed (kèm lý do); thiếu / quá ngắn ⇒ unreviewed; tệp sạch ⇒ clean', () => {
  const drop = 'ALTER TABLE a DROP COLUMN old_name;\n';
  assert.equal(S.reviewMigrationSql('CREATE TABLE a (id int);').status, 'clean');
  assert.equal(S.reviewMigrationSql(drop).status, 'unreviewed');
  assert.equal(S.reviewMigrationSql(`-- ${S.DESTRUCTIVE_MARKER}\n${drop}`).status, 'unreviewed', 'không lý do');
  assert.equal(S.reviewMigrationSql(`-- ${S.DESTRUCTIVE_MARKER} ok\n${drop}`).status, 'unreviewed', 'lý do quá ngắn');
  assert.equal(S.reviewMigrationSql(`SELECT '-- ${S.DESTRUCTIVE_MARKER} nằm trong chuỗi thì không tính';\n${drop}`).status, 'unreviewed', 'dấu phải là một dòng chú thích');
  const r = S.reviewMigrationSql(`-- ${S.DESTRUCTIVE_MARKER} cột đã chép sang new_name ở 0102, bản sao lưu 2026-12-29\n${drop}`);
  assert.equal(r.status, 'reviewed'); assert.match(r.reason, /new_name ở 0102/);
});

test('danh sách 12 tệp open-ketoan (chủ 2026-12-29, phương án b): đúng dấu vân ⇒ legacy; sửa một ký tự ⇒ hết miễn; danh sách đóng băng', () => {
  const src = JSON.parse(readFileSync(new URL('SOURCE.json', FIX), 'utf8'));
  assert.equal(src.commit, 'b871c79c7fc757475515ddaaa0f45a058cc85a0f');
  const files = readdirSync(FIX).filter((f) => f.endsWith('.sql')).sort();
  assert.equal(files.length, 12);
  assert.deepEqual(S.REVIEWED_LEGACY_DESTRUCTIVE.map((e) => e.file).sort(), files);
  let statements = 0;
  for (const f of files) {
    const sql = readFileSync(new URL(f, FIX), 'utf8');
    const r = S.reviewMigrationSql(sql);
    assert.equal(r.status, 'legacy', f); statements += r.statements.length;
    assert.equal(S.REVIEWED_LEGACY_DESTRUCTIVE.find((e) => e.file === f).checksum, migrationChecksum(sql));
    assert.equal(S.reviewMigrationSql(sql.replace(/\n/, '\n-- sửa\n')).status, 'unreviewed', `${f}: sửa nội dung ⇒ không còn khớp danh sách`);
    assert.equal(S.reviewMigrationSql(sql.replace(/\n/g, '\r\n')).status, 'legacy', `${f}: CRLF không phải "sửa"`);
  }
  assert.equal(statements, 26, '6 DROP COLUMN + 20 DROP TABLE');
  assert.ok(Object.isFrozen(S.REVIEWED_LEGACY_DESTRUCTIVE) && Object.isFrozen(S.REVIEWED_LEGACY_DESTRUCTIVE[0]));
  assert.throws(() => S.REVIEWED_LEGACY_DESTRUCTIVE.push({ checksum: 'x', app: 'y', file: 'z' }));
});

test('bộ migration của lõi không có tệp nào bị chặn', () => {
  const dir = new URL('../db/migrations/', import.meta.url);
  for (const f of readdirSync(dir).filter((x) => /^\d{4}_.+\.sql$/.test(x))) assert.notEqual(S.reviewMigrationSql(readFileSync(new URL(f, dir), 'utf8')).status, 'unreviewed', f);
});

// Dãy up đầy đủ của app (tương thích khi cài mới): lean04-app-sets.test.mjs, chạy khi có bản checkout (LEAN04_APP_DIRS) — ngoài danh sách kiểm của cổng.

let dir, c;
before(async () => { if (!url) return; c = new pg.Client({ connectionString: url }); await c.connect(); });
after(async () => { await c?.end(); if (dir) rmSync(dir, { recursive: true, force: true }); });
const mk = (files) => {
  dir = mkdtempSync(path.join(tmpdir(), 'lean04-'));
  for (const [f, sql] of Object.entries(files)) writeFileSync(path.join(dir, f), sql);
  return dir;
};
const applied = async () => (await c.query("SELECT name FROM schema_migrations WHERE source = 'thu' ORDER BY name")).rows.map((r) => r.name);

test('CSDL thật: DROP TABLE / DROP COLUMN / TRUNCATE chưa duyệt ⇒ MIGRATION_DESTRUCTIVE_UNREVIEWED, không áp tệp nào; có dấu ⇒ áp, lý do vào nhật ký', { skip }, async () => {
  const base = { '9001_tao.sql': 'CREATE TABLE lean04_t (id int, old_name text); INSERT INTO lean04_t VALUES (1, \'giữ\');' };
  await runMigrations(() => {}, { sources: [{ name: 'thu', dir: mk(base) }] });
  for (const [kind, bad] of [['DROP TABLE', 'DROP TABLE lean04_t;'], ['DROP COLUMN', 'ALTER TABLE lean04_t DROP old_name;'], ['TRUNCATE', 'TRUNCATE lean04_t;']]) {
    const d = mk({ ...base, '9002_sach.sql': 'CREATE TABLE lean04_sach (id int);', '9003_xoa.sql': `SELECT 1;\n${bad}\n` });
    const err = await runMigrations(() => {}, { sources: [{ name: 'thu', dir: d }] }).then(() => null, (e) => e);
    assert.equal(err?.code, 'MIGRATION_DESTRUCTIVE_UNREVIEWED', `${kind}: ${err?.message}`);
    assert.deepEqual(err.files.map((f) => [f.file, f.statements[0].line, f.statements[0].kind]), [['9003_xoa.sql', 2, kind]]);
    assert.match(err.message, /9003_xoa\.sql.*dòng 2/); assert.match(err.message, /bizcity:destructive-reviewed/);
    assert.deepEqual(await applied(), ['9001_tao.sql'], `${kind}: không áp tệp nào, kể cả tệp sạch 9002 đứng trước`);
    assert.equal((await c.query('SELECT old_name FROM lean04_t')).rows[0].old_name, 'giữ', `${kind}: dữ liệu còn nguyên`);
  }
  const logs = [];
  const d = mk({ ...base, '9003_xoa.sql': `-- ${S.DESTRUCTIVE_MARKER} cột cũ không còn ai đọc từ 0.9.17, đã sao lưu 2026-12-29\nALTER TABLE lean04_t DROP COLUMN old_name;\n` });
  assert.deepEqual(await runMigrations((m) => logs.push(m), { sources: [{ name: 'thu', dir: d }] }), ['9003_xoa.sql']);
  assert.ok(logs.some((m) => /9003_xoa\.sql.*DROP COLUMN dòng 2.*đã duyệt: cột cũ không còn ai đọc/.test(m)), logs.join('\n'));
  assert.equal((await c.query("SELECT count(*)::int n FROM information_schema.columns WHERE table_name = 'lean04_t' AND column_name = 'old_name'")).rows[0].n, 0);
  // tệp ĐÃ áp không bị xét lại (dấu vân giữ nguyên ⇒ chạy lại êm)
  assert.deepEqual(await runMigrations(() => {}, { sources: [{ name: 'thu', dir: d }] }), []);
});

test('CSDL thật: migration module cũng qua cổng (MIGRATION_DESTRUCTIVE_UNREVIEWED, không áp)', { skip }, async () => {
  const { runModuleMigrations } = await import('../dist/db/module-db.js');
  const d = mkdtempSync(path.join(tmpdir(), 'lean04-mod-')); mkdirSync(d, { recursive: true });
  writeFileSync(path.join(d, '0001_tao.sql'), 'CREATE TABLE IF NOT EXISTS ghi (id int);');
  writeFileSync(path.join(d, '0002_xoa.sql'), 'DROP TABLE ghi;');
  const err = await runModuleMigrations('lean04m', d).then(() => null, (e) => e);
  assert.equal(err?.code, 'MIGRATION_DESTRUCTIVE_UNREVIEWED', err?.message);
  assert.equal((await c.query("SELECT count(*)::int n FROM schema_migrations WHERE module = 'lean04m'")).rows[0].n, 0, 'không áp tệp nào của module');
  rmSync(d, { recursive: true, force: true });
});
