// [2026-12-28 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — phạm vi hệ thống tường minh của RLS (withSystemScope, bizcity.tenant_scope = 'all'), CSDL thật, vai ứng dụng không superuser.
//   Hai đơn vị + một dòng hệ thống (tenant_id NULL) trong bảng thử dùng đúng hàm bizcity_tenant_visible của lõi.
//   Bước 1 (0038): chưa đổi hành vi — ngoài ngữ cảnh đơn vị vẫn thấy mọi đơn vị; bước 2 (migration sau) đổi ca đó thành fail-closed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { sql } from 'kysely';
import { csdlMoi, skip } from './_csdl.mjs';

// Vai ứng dụng KHÔNG superuser: superuser luôn vượt RLS — thiếu dòng này test không đo gì.
process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob_b1_scope');
const A = '8101'; const B = '8102';
if (url) {
  const c0 = new pg.Client({ connectionString: url }); await c0.connect();
  try {
    for (const t of [A, B]) await c0.query('INSERT INTO tenants (id, code, name) VALUES ($1, $2, $2)', [t, `ob-b1-${t}`]);
    await c0.query(`CREATE TABLE ob_b1_rows (id bigint PRIMARY KEY, tenant_id bigint REFERENCES tenants(id), note text NOT NULL);
      ALTER TABLE ob_b1_rows ENABLE ROW LEVEL SECURITY; ALTER TABLE ob_b1_rows FORCE ROW LEVEL SECURITY;
      CREATE POLICY don_vi ON ob_b1_rows USING (bizcity_tenant_visible(tenant_id)) WITH CHECK (bizcity_tenant_visible(tenant_id));
      GRANT SELECT, INSERT, UPDATE, DELETE ON ob_b1_rows TO oc_app;
      INSERT INTO ob_b1_rows VALUES (1, ${A}, 'a'), (2, ${B}, 'b'), (3, NULL, 'he-thong');`);
  } finally { await c0.end(); }
}
const { db } = url ? await import('../dist/db/client.js') : {};
const { withRequestContext } = url ? await import('../dist/core/request-context.js') : {};
const { withSystemScope, systemScopeUses } = url ? await import('../dist/core/security/system-scope.js') : {};
after(() => db?.destroy());

const notes = async (conn) => (await conn.selectFrom('ob_b1_rows').select('note').orderBy('id').execute()).map((r) => r.note);
const inTenant = (t, fn) => withRequestContext({ requestId: `ob-b1-${t}`, correlationId: `ob-b1-${t}`, tenantId: t }, fn);

test('yêu cầu của đơn vị A: chỉ dòng của A + dòng hệ thống (tenant_id NULL)', { skip }, async () => {
  assert.deepEqual(await inTenant(A, () => notes(db)), ['a', 'he-thong']);
  assert.deepEqual(await inTenant(B, () => notes(db)), ['b', 'he-thong']);
});

test('withSystemScope: thấy mọi đơn vị chỉ bên trong fn; xong (kể cả khi fn ném) giao dịch quay về RLS của đơn vị', { skip }, async () => {
  const before = systemScopeUses()['events.dispatch'] ?? 0;
  await inTenant(A, () => db.transaction().execute(async (tx) => {
    assert.deepEqual(await withSystemScope(tx, 'events.dispatch', (st) => notes(st)), ['a', 'b', 'he-thong']);
    assert.deepEqual(await notes(tx), ['a', 'he-thong'], 'trả phạm vi ngay sau fn');
    await assert.rejects(withSystemScope(tx, 'events.dispatch', async () => { throw new Error('fn hỏng'); }), /fn hỏng/);
    assert.deepEqual(await notes(tx), ['a', 'he-thong'], 'fn ném lỗi (không phải lỗi CSDL) vẫn trả phạm vi');
  }));
  // db gốc ⇒ giao dịch riêng
  assert.deepEqual(await inTenant(B, () => withSystemScope(db, 'events.dispatch', (st) => notes(st))), ['a', 'b', 'he-thong']);
  assert.equal(systemScopeUses()['events.dispatch'], before + 3, 'mỗi lần mở được đếm theo lý do');
});

test('chỉ đúng giá trị all mở phạm vi; ghi cho đơn vị khác bị WITH CHECK chặn ngoài phạm vi hệ thống', { skip }, async () => {
  for (const v of ['ALL', 'yes', '1', ' all']) {
    const seen = await inTenant(A, () => db.transaction().execute(async (tx) => {
      await sql`SELECT set_config('bizcity.tenant_scope', ${v}, true)`.execute(tx);
      return notes(tx);
    }));
    assert.deepEqual(seen, ['a', 'he-thong'], `tenant_scope=${JSON.stringify(v)} không mở`);
  }
  await assert.rejects(inTenant(A, () => db.insertInto('ob_b1_rows').values({ id: 10, tenant_id: B, note: 'lan' }).execute()), /row-level security/);
  await inTenant(A, () => withSystemScope(db, 'events.clock', (st) => st.insertInto('ob_b1_rows').values({ id: 11, tenant_id: B, note: 'he-thong-ghi' }).execute()));
  assert.deepEqual(await inTenant(B, () => notes(db)), ['b', 'he-thong', 'he-thong-ghi']);
});

test('bước 1 (0038) chưa đổi hành vi: ngoài ngữ cảnh đơn vị vẫn thấy mọi đơn vị (bước 2 đổi thành fail-closed)', { skip }, async () => {
  assert.deepEqual(await notes(db), ['a', 'b', 'he-thong', 'he-thong-ghi']);
});
