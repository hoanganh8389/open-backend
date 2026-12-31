// [2026-12-31 06:39 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-338 — tên chỉ mục của bản nháp dài quá 63 byte: Postgres cắt còn 63 byte ⇒ hai trường cùng tiền tố dài trùng
//   tên, CREATE UNIQUE INDEX IF NOT EXISTS lặng lẽ bỏ qua cái thứ hai (trường unique không có chỉ mục), và bản nháp không bao giờ hết khác.
//   Tên ≤ 63 byte giữ nguyên từng byte (bản cài cũ không bị thêm chỉ mục thứ hai); chỉ tên sẽ bị cắt mới đổi sang dạng tiền tố + băm ngắn.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob05_long_index');
const { defineEntity, field } = await import('../dist/entity/entity.js');
const D = await import('../dist/entity/migration-draft.js');
const { db } = await import('../dist/db/client.js');

const TABLE = 'ob05li_customer_contract_registry_items'; // 39 bytes
const LONG_A = 'customer_reference_number_primary', LONG_B = 'customer_reference_number_secondary';
const Long = defineEntity({
  key: 'ob05li.item', label: 'Item', class: 'record', storage: { table: TABLE },
  permissions: { read: 'documents:read', write: 'documents:write' },
  fields: {
    [LONG_A]: field.code('A', { max: 40, unique: true }),
    [LONG_B]: field.code('B', { max: 40, unique: true }),
    short: field.text('Short', { optional: true, sort: true }),
  },
});
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const indexNames = (d) => d.statements.flatMap((s) => [...s.matchAll(/CREATE (?:UNIQUE )?INDEX IF NOT EXISTS (\S+) ON/g)].map((m) => m[1]));

let admin;
before(async () => { if (!url) return; admin = new pg.Client({ connectionString: url }); await admin.connect(); });
after(async () => { await admin?.end(); await db.destroy(); });
const draft = async () => (await D.draftEntityMigration(db, [Long]))[0];

test('L-338: index names fit in 63 bytes, are stable, distinct for two long fields, and short names stay byte-identical (pure)', () => {
  const a = indexNames(D.diffEntity(Long, undefined)), b = indexNames(D.diffEntity(Long, undefined));
  assert.deepEqual(a, b, 'same name twice in a row');
  assert.equal(a.length, 3);
  for (const n of a) assert.ok(bytes(n) <= 63, `${n} is ${bytes(n)} bytes`);
  assert.equal(new Set(a).size, 3, `distinct names: ${a}`);
  assert.ok(a.includes(`${TABLE}_short_idx`), 'a name of 63 bytes or fewer is unchanged');
});

test('L-338 on Postgres: two long unique fields get two unique indexes, and a second draft is empty', { skip }, async () => {
  await admin.query(D.renderMigrationDraft([await draft()], { generatedAt: 'T' }));
  const idx = (await admin.query(`SELECT indexdef FROM pg_indexes WHERE tablename = $1 AND indexdef LIKE 'CREATE UNIQUE INDEX%'`, [TABLE])).rows.map((r) => r.indexdef);
  assert.ok(idx.some((d) => d.includes(`(tenant_id, ${LONG_A})`)), `unique index on ${LONG_A}: ${idx}`);
  assert.ok(idx.some((d) => d.includes(`(tenant_id, ${LONG_B})`)), `unique index on ${LONG_B}: ${idx}`);
  const again = await draft();
  assert.deepEqual([again.statements, again.refusals], [[], []], JSON.stringify(again));
});

test('L-338: a draft that already ran under the old truncated name is reported for review; a short name never is (pure)', () => {
  const legacy = `${TABLE}_${LONG_A}_key`.slice(0, 63); // what Postgres made of the old name (ASCII: bytes = characters)
  const live = { columns: new Map(), indexes: new Set([legacy, `${TABLE}_short_idx`]), rls: true, forceRls: true, tenantPolicy: true };
  const d = D.diffEntity(Long, live);
  const notes = d.notes.filter((n) => n.includes('truncated'));
  // both long fields truncated to the same old name (that was the collision): one note each, naming its new index; the short index gets none
  assert.equal(notes.length, 2, JSON.stringify(d.notes));
  for (const [i, f] of [LONG_A, LONG_B].entries()) assert.ok(notes[i].includes(legacy) && notes[i].includes(D.indexName(TABLE, f, 'key')), notes[i]);
  assert.ok(!d.notes.some((n) => n.includes('short_idx')));
});
