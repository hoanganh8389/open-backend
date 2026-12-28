// [2026-12-28 07:50 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — bản nháp migration từ khai báo thực thể, so với Postgres THẬT (chỉ đọc):
//   CSDL mới ⇒ bản nháp tạo đủ (bảng + RLS + chỉ mục) · áp bản nháp rồi chạy lại ⇒ không còn khác (không tệp) · thêm trường ⇒ chỉ ADD COLUMN ·
//   bỏ trường ⇒ từ chối, không SQL · thu hẹp kiểu ⇒ từ chối · đổi nullable / mặc định ⇒ ALTER · thiếu RLS ⇒ khối RLS · đọc trong giao dịch read only, không đổi schema.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob05_r2_draft');
const { defineEntity, field } = await import('../dist/entity/entity.js');
const D = await import('../dist/entity/migration-draft.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const Thing = defineEntity({
  key: 'ob05r2.thing', label: 'Thing', class: 'record', storage: { table: 'ob05r2_thing' }, lifecycle: 'archive',
  permissions: { read: 'documents:read', write: 'documents:write' },
  fields: {
    name: field.text('Name', { max: 80 }),
    code: field.code('Code', { max: 20, unique: true }),
    qty: field.number('Qty', { optional: true }),
    price: field.money('Price', { default: 0 }),
    active: field.bool('Active', { default: true }),
    kind: field.enum('Kind', ['a', 'b'], { default: 'a' }),
    due: field.date('Due', { optional: true }),
  },
});
/** Variant of the model (same entity, other fields) — diffEntity is pure, so a variant needs no second registration. */
const variant = (fields) => ({ ...Thing, fields });

let admin;
before(async () => { if (!url) return; admin = new pg.Client({ connectionString: url }); await admin.connect(); });
after(async () => { await admin?.end(); await db.destroy(); });
const draft = async (def = Thing) => (await D.draftEntityMigration(db, [def]))[0];
const relations = async () => (await admin.query("SELECT count(*)::int n FROM pg_class c JOIN pg_namespace s ON s.oid = c.relnamespace WHERE s.nspname = 'public'")).rows[0].n;

test('chuẩn hoá mặc định: bỏ ép kiểu, ngoặc, nháy quanh số', () => {
  assert.equal(D.normDefault("''::text"), "''");
  assert.equal(D.normDefault("'a'::text"), "'a'");
  assert.equal(D.normDefault("'0'::numeric"), '0');
  assert.equal(D.normDefault('(0)::numeric(18,2)'), '0');
  assert.equal(D.normDefault('false'), 'false');
  assert.equal(D.normDefault(null), null);
});

test('CSDL mới ⇒ bản nháp tạo đủ; đọc read only, không đổi schema', { skip }, async () => {
  const before = await relations();
  const d = await draft();
  assert.equal(await relations(), before, 'tạo bản nháp không tạo gì trong CSDL');
  assert.equal(d.create, true); assert.deepEqual(d.refusals, []);
  const sqlText = D.renderMigrationDraft([d], { generatedAt: 'T' });
  assert.match(sqlText, /CREATE TABLE IF NOT EXISTS ob05r2_thing \(/);
  assert.match(sqlText, /code text NOT NULL CHECK \(length\(code\) <= 20\)/);
  assert.match(sqlText, /price numeric\(18,2\) NOT NULL DEFAULT 0/);
  assert.match(sqlText, /kind text NOT NULL DEFAULT 'a' CHECK \(kind IN \('a', 'b'\)\)/);
  assert.match(sqlText, /qty numeric,/); assert.match(sqlText, /archived_at timestamptz/);
  assert.match(sqlText, /ALTER TABLE ob05r2_thing FORCE ROW LEVEL SECURITY;/);
  assert.match(sqlText, /CREATE POLICY tenant_isolation ON ob05r2_thing USING \(bizcity_tenant_visible\(tenant_id\)\) WITH CHECK \(bizcity_tenant_visible\(tenant_id\)\);/);
  assert.match(sqlText, /CREATE UNIQUE INDEX IF NOT EXISTS ob05r2_thing_code_key ON ob05r2_thing \(tenant_id, code\);/);
  // chỉ đọc: kết nối của bản nháp từ chối ghi
  await assert.rejects(db.transaction().setAccessMode('read only').execute(async (trx) => {
    const { sql } = await import('kysely');
    await sql`CREATE TABLE ob05r2_khong_duoc (x int)`.execute(trx);
  }), /read-only transaction/);
});

test('áp bản nháp rồi chạy lại ⇒ không còn khác, không có tệp', { skip }, async () => {
  await admin.query(D.renderMigrationDraft([await draft()], { generatedAt: 'T' }));
  const d = await draft();
  assert.equal(d.create, false);
  assert.deepEqual(d.statements, [], JSON.stringify(d.statements));
  assert.deepEqual(d.refusals, []);
  assert.equal(D.renderMigrationDraft([d], { generatedAt: 'T' }), null);
  // migration viết tay của collection mẫu (examples/lean-notes 9201) khớp khai báo của nó ⇒ không khác
  await admin.query(readFileSync(new URL('../../../examples/lean-notes/migrations/9201_lean_note.sql', import.meta.url), 'utf8'));
  const lean = await draft(L.Note);
  assert.deepEqual([lean.statements, lean.refusals], [[], []], JSON.stringify(lean));
});

test('thêm trường ⇒ chỉ ADD COLUMN; trường bắt buộc không mặc định ⇒ thêm nullable + dòng SET NOT NULL để duyệt', { skip }, async () => {
  const d = await draft(variant({ ...Thing.fields, note: field.text('Note', { optional: true, max: 500 }), ref_no: field.code('Ref', { max: 30 }) }));
  assert.equal(d.create, false); assert.deepEqual(d.refusals, []);
  const exec = d.statements.filter((s) => !s.startsWith('--'));
  assert.ok(exec.every((s) => /^ALTER TABLE ob05r2_thing ADD COLUMN IF NOT EXISTS |^CREATE INDEX IF NOT EXISTS ob05r2_thing_ref_no_idx ON ob05r2_thing \(tenant_id, ref_no\);$/.test(s)), exec.join('\n'));
  assert.ok(exec.includes('ALTER TABLE ob05r2_thing ADD COLUMN IF NOT EXISTS note text CHECK (length(note) <= 500);'));
  assert.ok(exec.some((s) => s === 'ALTER TABLE ob05r2_thing ADD COLUMN IF NOT EXISTS ref_no text CHECK (length(ref_no) <= 30);'), 'thêm nullable trước');
  assert.ok(d.statements.some((s) => s.includes('-- ALTER TABLE ob05r2_thing ALTER COLUMN ref_no SET NOT NULL;')), 'SET NOT NULL để comment, chờ điền dữ liệu');
  assert.equal(d.statements.some((s) => /DROP|CREATE TABLE/.test(s.replace(/DROP POLICY IF EXISTS/g, ''))), false);
});

test('bỏ trường ⇒ từ chối, không có SQL', { skip }, async () => {
  const { qty: _bo, ...rest } = Thing.fields;
  const d = await draft(variant(rest));
  assert.deepEqual(d.statements, []);
  assert.equal(d.refusals.length, 1);
  assert.equal(d.refusals[0].kind, 'drop-column'); assert.equal(d.refusals[0].column, 'qty');
  assert.match(d.refusals[0].reason, /dropping loses data/);
  assert.equal(D.renderMigrationDraft([d], { generatedAt: 'T' }), null, 'chỉ có từ chối ⇒ không có tệp');
  // đổi tên = bỏ + thêm: từ chối nêu khả năng đổi tên
  const r = await draft(variant({ ...rest, quantity: field.number('Qty', { optional: true }) }));
  assert.match(r.refusals[0].reason, /renamed to quantity/);
});

test('thu hẹp / đổi kiểu ⇒ từ chối; nới kiểu ⇒ ALTER TYPE; đổi nullable / mặc định ⇒ ALTER', { skip }, async () => {
  // money(18,2) ⇒ money scale 0 (numeric(18,0)) thu hẹp phần lẻ
  const n = await draft(variant({ ...Thing.fields, price: field.money('Price', { default: 0, scale: 0 }) }));
  assert.deepEqual(n.refusals.map((r) => [r.kind, r.column]), [['type-change', 'price']]);
  assert.equal(n.statements.some((s) => s.includes('price')), false);
  // number ⇒ text: đổi kiểu
  const t = await draft(variant({ ...Thing.fields, qty: field.text('Qty', { optional: true }) }));
  assert.deepEqual(t.refusals.map((r) => [r.kind, r.column]), [['type-change', 'qty']]);
  // nới: numeric(18,2) ⇒ numeric(18,4)? (18-4 < 18-2 ⇒ thu hẹp phần nguyên) — từ chối; numeric ⇒ không giới hạn: nới
  const w = await draft(variant({ ...Thing.fields, price: field.number('Price', { default: 0 }) }));
  assert.deepEqual(w.refusals, []);
  assert.ok(w.statements.includes('ALTER TABLE ob05r2_thing ALTER COLUMN price TYPE numeric;'), w.statements.join('\n'));
  // nullable + mặc định
  const c = await draft(variant({ ...Thing.fields, qty: field.number('Qty', { default: 1 }), name: field.text('Name', { max: 80, optional: true }), active: field.bool('Active', { default: false }) }));
  assert.deepEqual(c.refusals, []);
  assert.ok(c.statements.some((s) => s.endsWith('ALTER TABLE ob05r2_thing ALTER COLUMN qty SET NOT NULL;') && s.startsWith('-- REVIEW')), c.statements.join('\n'));
  assert.ok(c.statements.includes('ALTER TABLE ob05r2_thing ALTER COLUMN qty SET DEFAULT 1;'));
  assert.ok(c.statements.includes('ALTER TABLE ob05r2_thing ALTER COLUMN name DROP NOT NULL;'));
  assert.ok(c.statements.includes('ALTER TABLE ob05r2_thing ALTER COLUMN active SET DEFAULT false;'));
  // bỏ mặc định
  const nd = await draft(variant({ ...Thing.fields, kind: field.enum('Kind', ['a', 'b']) }));
  assert.ok(nd.statements.includes('ALTER TABLE ob05r2_thing ALTER COLUMN kind DROP DEFAULT;'));
});

test('bảng có sẵn thiếu RLS / chỉ mục ⇒ bổ sung; lớp không hỗ trợ ⇒ từ chối', { skip }, async () => {
  await admin.query('ALTER TABLE ob05r2_thing NO FORCE ROW LEVEL SECURITY; DROP POLICY tenant_isolation ON ob05r2_thing; DROP INDEX ob05r2_thing_code_key');
  const d = await draft();
  assert.deepEqual(d.statements, [
    'ALTER TABLE ob05r2_thing FORCE ROW LEVEL SECURITY;',
    'DROP POLICY IF EXISTS tenant_isolation ON ob05r2_thing;',
    'CREATE POLICY tenant_isolation ON ob05r2_thing USING (bizcity_tenant_visible(tenant_id)) WITH CHECK (bizcity_tenant_visible(tenant_id));',
    'CREATE UNIQUE INDEX IF NOT EXISTS ob05r2_thing_code_key ON ob05r2_thing (tenant_id, code);',
  ]);
  await admin.query(D.renderMigrationDraft([d], { generatedAt: 'T' }));
  assert.deepEqual((await draft()).statements, []);
  const doc = D.diffEntity({ ...Thing, class: 'document' }, undefined);
  assert.deepEqual([doc.statements, doc.refusals[0].kind], [[], 'unsupported-class']);
  const mod = D.diffEntity({ ...Thing, storage: { table: 'x', module: 'ob05r2' } }, undefined);
  assert.equal(mod.refusals[0].kind, 'module-schema');
});

// [2026-12-29 02:59 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — L-265: bản nháp đọc schema bằng kết nối riêng của chủ bảng (DATABASE_URL), chỉ đọc; thiếu DATABASE_URL
//   ⇒ lỗi rõ, KHÔNG lùi về pool lõi (vai trò ứng dụng). Các ca trên chạy dưới DB_SET_ROLE=oc_app phải ra đúng như chạy bằng chủ bảng.
test('L-265: không có DATABASE_URL ⇒ NOT_READY MIGRATION_DRAFT_NO_OWNER_URL, không lùi về pool / vai trò ứng dụng', async () => {
  const keep = process.env.DATABASE_URL;
  delete process.env.DATABASE_URL;
  try {
    const e = await D.draftEntityMigration(db, [Thing]).then(() => null, (x) => x);
    assert.ok(e, 'phải từ chối, không đọc qua pool');
    assert.deepEqual([e.code, e.details?.reason], ['NOT_READY', 'MIGRATION_DRAFT_NO_OWNER_URL']);
    assert.match(e.details?.remedy ?? '', /DATABASE_URL/);
  } finally { process.env.DATABASE_URL = keep; }
});
