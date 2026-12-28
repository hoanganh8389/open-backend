// [2026-12-28 11:00 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — createFirstOwner({ createTenant: true }) với vai runtime KHÔNG superuser / BYPASSRLS + trigger của app trên tenants ghi bảng FORCE RLS
//   (ca open-ketoan thật). Trước bản sửa: INSERT tenants chạy khi chưa gắn đơn vị ⇒ trigger ghi bảng RLS bị WITH CHECK chặn (RLS đóng khi thiếu đơn vị, 0039). Sau: gắn đơn vị trước khi chèn.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app'; // vai ứng dụng không superuser: superuser vượt RLS, thiếu dòng này test không đo gì
const url = await csdlMoi('oc_t_ob_b1_first_owner');
if (url) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try {
    await c.query(`CREATE TABLE ob_b1_tenant_log (tenant_id bigint NOT NULL REFERENCES tenants(id), note text NOT NULL);
      ALTER TABLE ob_b1_tenant_log ENABLE ROW LEVEL SECURITY; ALTER TABLE ob_b1_tenant_log FORCE ROW LEVEL SECURITY;
      CREATE POLICY don_vi ON ob_b1_tenant_log USING (bizcity_tenant_visible(tenant_id)) WITH CHECK (bizcity_tenant_visible(tenant_id));
      GRANT SELECT, INSERT ON ob_b1_tenant_log TO oc_app;
      CREATE FUNCTION ob_b1_tenant_created() RETURNS trigger LANGUAGE plpgsql AS \$f\$ BEGIN INSERT INTO ob_b1_tenant_log VALUES (NEW.id, 'created'); RETURN NEW; END \$f\$;
      GRANT EXECUTE ON FUNCTION ob_b1_tenant_created() TO oc_app;
      CREATE TRIGGER ob_b1_tenant_created AFTER INSERT ON tenants FOR EACH ROW EXECUTE FUNCTION ob_b1_tenant_created();`);
    assert.equal((await c.query('SELECT rolsuper OR rolbypassrls AS p FROM pg_roles WHERE rolname = $1', ['oc_app'])).rows[0].p, false);
  } finally { await c.end(); }
}
const { db } = url ? await import('../dist/db/client.js') : {};
const { createFirstOwner } = url ? await import('../dist/core/first-owner.js') : {};
after(() => db?.destroy());

test('createFirstOwner tạo đơn vị đầu tiên: trigger của app trên tenants ghi bảng FORCE RLS được (vai không superuser)', { skip }, async () => {
  const r = await createFirstOwner(db, { createTenant: true, tenantCode: 'ob-b1', email: 'owner@ob-b1.local', by: 'test' });
  assert.ok(r.tenantId && r.userId, JSON.stringify(r));
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { assert.deepEqual((await c.query('SELECT tenant_id::text AS t, note FROM ob_b1_tenant_log')).rows, [{ t: r.tenantId, note: 'created' }]); } finally { await c.end(); }
});
