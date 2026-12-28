// [2026-12-28 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — phạm vi hệ thống tường minh của RLS (withSystemScope, bizcity.tenant_scope = 'all'), CSDL thật, vai ứng dụng không superuser.
//   Hai đơn vị + một dòng hệ thống (tenant_id NULL) trong bảng thử dùng đúng hàm bizcity_tenant_visible của lõi.
//   Bước 1 (0038): phạm vi hệ thống; bước 2 (0039): ngoài ngữ cảnh đơn vị chỉ thấy dòng hệ thống (fail-closed).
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

// [2026-12-28 09:58 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — bước 2 (0039): lật ca "ngoài ngữ cảnh" thành fail-closed + hai đơn vị + gắn đơn vị đã biết
test('bước 2 (0039) fail-closed: ngoài ngữ cảnh đơn vị chỉ thấy dòng hệ thống, không ghi được dòng của đơn vị nào', { skip }, async () => {
  assert.deepEqual(await notes(db), ['he-thong']);
  assert.deepEqual(await db.transaction().execute((tx) => notes(tx)), ['he-thong'], 'giao dịch không đơn vị cũng đóng');
  await assert.rejects(db.insertInto('ob_b1_rows').values({ id: 20, tenant_id: A, note: 'mo' }).execute(), /row-level security/);
  const upd = await db.updateTable('ob_b1_rows').set({ note: 'sua' }).where('tenant_id', '=', A).executeTakeFirst();
  assert.equal(Number(upd.numUpdatedRows), 0, 'UPDATE ngoài ngữ cảnh không chạm dòng của đơn vị');
  await db.insertInto('ob_b1_rows').values({ id: 21, tenant_id: null, note: 'he-thong-2' }).execute();
  assert.deepEqual(await notes(db), ['he-thong', 'he-thong-2'], 'dòng hệ thống vẫn ghi / thấy');
});

test('bước 2: hai đơn vị không thấy nhau; withKnownTenant gắn đúng MỘT đơn vị, không đổi đơn vị của ngữ cảnh đã có', { skip }, async () => {
  const { withKnownTenant } = await import('../dist/core/security/tenant-bind.js');
  assert.deepEqual(await withKnownTenant(db, A, () => notes(db)), ['a', 'he-thong', 'he-thong-2']);
  assert.deepEqual(await db.transaction().execute(async (tx) => {
    const inA = await withKnownTenant(tx, B, () => notes(tx));
    return [inA, await notes(tx)];
  }), [['b', 'he-thong', 'he-thong-ghi', 'he-thong-2'], ['he-thong', 'he-thong-2']], 'giao dịch: gắn cục bộ rồi trả về rỗng');
  assert.deepEqual(await inTenant(A, () => withKnownTenant(db, B, () => notes(db))), ['a', 'he-thong', 'he-thong-2'], 'ngữ cảnh A giữ A');
  await assert.rejects(inTenant(B, () => db.insertInto('ob_b1_rows').values({ id: 22, tenant_id: A, note: 'cheo' }).execute()), /row-level security/);
});

// [2026-12-28 10:26 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — phiên MỚI chưa từng qua withSystemScope / enterTenant: bizcity.tenant_scope chưa đặt ⇒ current_setting(…, true) là NULL.
//   Thân 0039 bản đầu (d43885d5, không COALESCE phạm vi) ra NULL ở đây (RLS vẫn chặn, nhưng hợp đồng boolean + tự kiểm vỡ); phiên đã qua withSystemScope có '' nên che lỗi.
const freshClient = async () => { const c = new pg.Client({ connectionString: url }); await c.connect(); return c; };
const CORE_0039 = new URL('../db/migrations/0039_platform_dong_khi_thieu_don_vi.sql', import.meta.url);
const BODY_D43885 = "CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint) RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE AS $f$ SELECT current_setting('bizcity.tenant_scope', true) = 'all' OR row_tenant IS NULL OR COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, false) $f$";

test('phiên mới (chưa đặt tenant_scope, chưa đặt tenant_id): thiếu đơn vị ⇒ ĐÚNG false (không NULL); dòng hệ thống ⇒ true; đơn vị gắn ⇒ true', { skip }, async () => {
  const c = await freshClient();
  try {
    const r = (await c.query("SELECT current_setting('bizcity.tenant_scope', true) AS scope, current_setting('bizcity.tenant_id', true) AS tid, bizcity_tenant_visible(8101::bigint) AS v, bizcity_tenant_visible(NULL) AS sys")).rows[0];
    assert.deepEqual(r, { scope: null, tid: null, v: false, sys: true }, 'phiên mới: phạm vi + đơn vị chưa đặt (NULL)');
    await c.query('BEGIN'); await c.query("SELECT set_config('bizcity.tenant_id', '8101', true)");
    assert.deepEqual((await c.query('SELECT bizcity_tenant_visible(8101::bigint) AS mine, bizcity_tenant_visible(8102::bigint) AS other')).rows[0], { mine: true, other: false });
    await c.query('ROLLBACK');
  } finally { await c.end(); }
});

test('tự kiểm RLS (readiness / doctor): phiên mới ⇒ đạt; thân ra NULL (d43885d5) hoặc mở ⇒ không đạt; trả thân 0039 ⇒ đạt', { skip }, async () => {
  const { checkRlsFailClosed } = await import('../dist/core/security/rls-guard.js');
  const { readFileSync } = await import('node:fs');
  const c = await freshClient();
  try {
    assert.equal((await checkRlsFailClosed(c)).ok, true);
    await c.query(BODY_D43885);
    const c2 = await freshClient();
    try {
      assert.equal((await c2.query('SELECT bizcity_tenant_visible(8101::bigint) AS v')).rows[0].v, null, 'đỏ trước: thân d43885d5 ra NULL trên phiên mới');
      const g = await checkRlsFailClosed(c2);
      assert.equal(g.ok, false); assert.match(g.detail, /UAR_RLS_FAIL_OPEN .*returns NULL \(not false\)/);
    } finally { await c2.end(); }
    await c.query("CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint) RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE AS $f$ SELECT COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, true) $f$");
    const g2 = await checkRlsFailClosed(c);
    assert.equal(g2.ok, false); assert.match(g2.detail, /returns true \(not false\).*an app migration redefined it fail-open/); assert.match(g2.hint, /0039/);
  } finally { await c.query(readFileSync(CORE_0039, 'utf8')); await c.end(); }
  const c3 = await freshClient();
  try { assert.equal((await checkRlsFailClosed(c3)).ok, true, 'thân 0039 trả lại ⇒ đạt'); } finally { await c3.end(); }
});
