// [2026-12-31 10:06 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-387 — bản nháp migration (OB05-R2) viết mặc định số đúng như JS in ra (1e+21, 1e-7) hoặc như người khai
//   ('010'); Postgres lưu mặc định số ở dạng thập phân chuẩn (1000000000000000000000, 0.0000001, 10) ⇒ lần nháp sau so khác ⇒ SET DEFAULT mãi, bản nháp không bao giờ hết khác.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob05_numdef');
const { defineEntity, field } = await import('../dist/entity/entity.js');
const D = await import('../dist/entity/migration-draft.js');
const { db } = await import('../dist/db/client.js');

const Item = defineEntity({
  key: 'ob05nd.item', label: 'Item', class: 'record', storage: { table: 'ob05nd_item' },
  permissions: { read: 'documents:read', write: 'documents:write' },
  fields: {
    big: field.number('Big', { default: 1e21 }),
    tiny: field.number('Tiny', { default: 0.0000001 }),
    lead: field.number('Lead', { default: '010' }),
    neg: field.money('Neg', { default: '-00.50' }),
    plain: field.money('Plain', { default: 12.5 }),
  },
});

let admin;
before(async () => { if (!url) return; admin = new pg.Client({ connectionString: url }); await admin.connect(); });
after(async () => { await admin?.end(); await db.destroy(); });
const draft = async () => (await D.draftEntityMigration(db, [Item]))[0];

test('L-387: numeric defaults are written as plain canonical decimals (pure)', () => {
  const text = D.diffEntity(Item, undefined).statements.join('\n');
  assert.match(text, /big numeric NOT NULL DEFAULT 1000000000000000000000[ ,\n]/, text);
  assert.match(text, /tiny numeric NOT NULL DEFAULT 0\.0000001[ ,\n]/, text);
  assert.match(text, /lead numeric NOT NULL DEFAULT 10[ ,\n]/, text);
  assert.match(text, /neg numeric\(18,2\) NOT NULL DEFAULT -0\.50[ ,\n]/, text);
  assert.match(text, /plain numeric\(18,2\) NOT NULL DEFAULT 12\.5[ ,\n]/, text);
  assert.doesNotMatch(text, /DEFAULT [^ ,\n]*e[+-]/i, 'no exponent form');
});

test('L-387: after applying the draft, a second draft has no SET DEFAULT (Postgres)', { skip }, async () => {
  await admin.query(D.renderMigrationDraft([await draft()], { generatedAt: 'T' }));
  const d = await draft();
  assert.deepEqual([d.statements, d.refusals], [[], []], JSON.stringify(d));
});
