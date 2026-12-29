// [2026-12-28 11:42 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — đổi khoá gốc bí mật dưới vai KHÔNG superuser (tenant_secret_keys FORCE RLS, RLS đóng khi thiếu đơn vị 0039):
//   hai đơn vị ⇒ mã lại 2 khoá dữ liệu, giải được bằng khoá mới, khoá cũ không mở được nữa. Trước bản sửa: SELECT … FOR UPDATE ngoài đơn vị ⇒ 0 dòng ⇒
//   { rewrapped: 0 } không lỗi ⇒ người vận hành bỏ khoá cũ là mất mọi bí mật (lớp mất dữ liệu).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob_b1_secrets');
const S = url ? await import('../dist/core/secrets.js') : {};
const { db } = url ? await import('../dist/db/client.js') : {};
const { withRequestContext } = url ? await import('../dist/core/request-context.js') : {};
after(async () => { await db?.destroy(); S.useSecretsMasterKey?.(undefined); });

const OLD = Buffer.alloc(32, 1).toString('hex'), NEW = Buffer.alloc(32, 2).toString('hex');
const inT = (t, fn) => withRequestContext({ requestId: `sec-${t}`, correlationId: `sec-${t}`, tenantId: String(t) }, fn);
const api = (trx, t) => S.secretsFor(trx, { tenantId: t, module: 'obsec', actor: 'user:1', declared: S.moduleSecretDecls('obsec') });

test('đổi khoá gốc: hai đơn vị ⇒ mã lại 2, khoá mới giải được, khoá cũ không mở được', { skip }, async () => {
  S.registerModuleSecrets('obsec', [{ name: 'obsec.token', scope: 'tenant', label: 'Token' }]);
  const a = await themDonVi(url, 'obsec-a'), b = await themDonVi(url, 'obsec-b');
  S.useSecretsMasterKey(OLD);
  for (const t of [a, b]) await inT(t, () => db.transaction().execute((trx) => api(trx, t).set('obsec.token', `bi-mat-${t}`)));
  const r = await S.rotateSecretsMasterKey(db, OLD, NEW);
  assert.deepEqual(r, { rewrapped: 2, skipped: 0, foreign: 0 });
  S.useSecretsMasterKey(NEW);
  for (const t of [a, b]) assert.equal(await inT(t, () => db.transaction().execute((trx) => api(trx, t).get('obsec.token'))), `bi-mat-${t}`);
  S.useSecretsMasterKey(OLD);
  await assert.rejects(inT(a, () => db.transaction().execute((trx) => api(trx, a).get('obsec.token'))), /không khớp/);
  S.useSecretsMasterKey(NEW);
  assert.deepEqual(await S.rotateSecretsMasterKey(db, OLD, NEW), { rewrapped: 0, skipped: 2, foreign: 0 }, 'chạy lại vô hại');
});

// [2026-12-28 11:44 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — hàm RLS bị định nghĩa lại không nhận phạm vi hệ thống ⇒ đổi khoá DỪNG (SECRETS_ROTATE_BLIND), không báo 0, không đổi gì
test('đổi khoá gốc khi hàm RLS không cho phạm vi hệ thống thấy hết ⇒ dừng có lý do, không đổi khoá nào', { skip }, async () => {
  const pg = (await import('pg')).default;
  const c = new pg.Client({ connectionString: url }); await c.connect();
  const src = (await c.query("SELECT pg_get_functiondef('public.bizcity_tenant_visible(bigint)'::regprocedure) AS d")).rows[0].d;
  const before = (await c.query('SELECT tenant_id::text, master_fingerprint FROM tenant_secret_keys ORDER BY 1')).rows;
  try {
    await c.query("CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint) RETURNS boolean LANGUAGE sql STABLE PARALLEL SAFE AS \$f\$ SELECT row_tenant IS NULL OR COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, false) \$f\$");
    await assert.rejects(S.rotateSecretsMasterKey(db, NEW, OLD), (e) => e?.details?.reason === 'SECRETS_ROTATE_BLIND' || /mọi đơn vị/.test(e.message));
    assert.deepEqual((await c.query('SELECT tenant_id::text, master_fingerprint FROM tenant_secret_keys ORDER BY 1')).rows, before, 'không đổi khoá nào');
  } finally { await c.query(src); await c.end(); }
});
