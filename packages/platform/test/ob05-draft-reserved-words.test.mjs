// [2026-12-31 05:35 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-337 — bản nháp migration với trường trùng từ khoá SQL (order, user, group…): defineEntity nhận tên đó
//   (COL_RE chỉ kiểm khuôn chữ), nhưng bản nháp viết tên trần ⇒ CREATE TABLE / CHECK / CREATE INDEX lỗi cú pháp trên Postgres thật.
//   Áp bản nháp phải chạy được, và chạy lại bản nháp sau khi áp ⇒ không còn khác.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob05_reserved');
const { defineEntity, field } = await import('../dist/entity/entity.js');
const D = await import('../dist/entity/migration-draft.js');
const { db } = await import('../dist/db/client.js');

const Item = defineEntity({
  key: 'ob05rw.item', label: 'Item', class: 'record', storage: { table: 'ob05rw_item' },
  permissions: { read: 'documents:read', write: 'documents:write' },
  fields: {
    order: field.number('Order', { min: 0, sort: true }),
    user: field.text('User', { max: 40 }),
    group: field.enum('Group', ['a', 'b'], { default: 'a', unique: true }),
    check: field.bool('Check', { default: false }),
    limit: field.money('Limit', { optional: true }),
  },
});

let admin;
before(async () => { if (!url) return; admin = new pg.Client({ connectionString: url }); await admin.connect(); });
after(async () => { await admin?.end(); await db.destroy(); });
const draft = async (def = Item) => (await D.draftEntityMigration(db, [def]))[0];

test('L-337: reserved-word field names are quoted in the draft (pure)', () => {
  const d = D.diffEntity(Item, undefined);
  const text = d.statements.join('\n');
  for (const w of ['order', 'user', 'group', 'check', 'limit']) assert.match(text, new RegExp(`"${w}" `), `${w} must be quoted: ${text}`);
  assert.match(text, /CREATE INDEX IF NOT EXISTS ob05rw_item_order_idx ON ob05rw_item \(tenant_id, "order"\);/);
  assert.match(text, /CHECK \(length\("user"\) <= 40\)/);
});

test('L-337: the draft for reserved-word fields applies on Postgres, and a second draft is empty', { skip }, async () => {
  await admin.query(D.renderMigrationDraft([await draft()], { generatedAt: 'T' }));
  const d = await draft();
  assert.equal(d.create, false);
  assert.deepEqual([d.statements, d.refusals], [[], []], JSON.stringify(d));
  // a later field change on a reserved-word column is quoted too (ALTER … SET DEFAULT / DROP NOT NULL)
  const changed = { ...Item, fields: { ...Item.fields, order: field.number('Order', { min: 0, sort: true, optional: true, default: 1 }) } };
  const c = await draft(changed);
  assert.ok(c.statements.length > 0, 'nullable + default change is drafted');
  await admin.query(c.statements.join('\n'));
  assert.deepEqual((await draft(changed)).statements, []);
});
