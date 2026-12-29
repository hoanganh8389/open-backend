// [2026-12-29 10:02 AM Johnny Chu - Chu Hoàng Anh] OB-L2-OCAPP — test lõi chạy dưới vai ứng dụng oc_app theo MẶC ĐỊNH (csdlMoi đặt DB_SET_ROLE); test cần vai chủ CSDL phải khai BIZCITY_TEST_VAI=chu.
//   Tệp này KHÔNG tự đặt DB_SET_ROLE (xoá biến runner đặt) để chứng minh mặc định: kết nối qua `db` là oc_app, không phải chủ / superuser.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { sql } from 'kysely';

delete process.env.DB_SET_ROLE; delete process.env.BIZCITY_TEST_VAI;
const { csdlMoi, datVaiChay, kiemVaiDaNap, VAI_CHU, skip } = await import('./_csdl.mjs');
const url = await csdlMoi('oc_t_vai_mac_dinh');
const { db } = await import('../dist/db/client.js');
after(async () => { await db.destroy(); });

test('csdlMoi không có khai báo ⇒ DB_SET_ROLE=oc_app, kết nối của lõi chạy bằng oc_app (RLS có hiệu lực)', { skip }, async () => {
  assert.equal(process.env.DB_SET_ROLE, 'oc_app');
  const { env } = await import('../dist/config/env.js');
  assert.equal(env.DB_SET_ROLE, 'oc_app');
  const r = (await sql`SELECT current_user AS u, (SELECT rolsuper OR rolbypassrls FROM pg_roles WHERE rolname = current_user) AS vuot`.execute(db)).rows[0];
  assert.deepEqual([r.u, r.vuot], ['oc_app', false]);
  assert.ok(url);
});

test('datVaiChay: mặc định oc_app; giữ vai đã đặt; khai chủ ⇒ không vai; khai mâu thuẫn / lạ ⇒ ném', () => {
  const e1 = {}; assert.equal(datVaiChay(e1), 'oc_app'); assert.equal(e1.DB_SET_ROLE, 'oc_app');
  const e2 = { DB_SET_ROLE: 'vai_khac' }; assert.equal(datVaiChay(e2), 'vai_khac');
  const e3 = { BIZCITY_TEST_VAI: VAI_CHU }; assert.equal(datVaiChay(e3), null); assert.equal(e3.DB_SET_ROLE, undefined);
  assert.throws(() => datVaiChay({ BIZCITY_TEST_VAI: VAI_CHU, DB_SET_ROLE: 'oc_app' }), /mâu thuẫn/);
  assert.throws(() => datVaiChay({ BIZCITY_TEST_VAI: 'superuser' }), /không hợp lệ/);
});

test('kiemVaiDaNap: cấu hình đã nạp không vai mà không khai chủ ⇒ ném; khai chủ ⇒ qua; vai lệch ⇒ ném', () => {
  assert.throws(() => kiemVaiDaNap(undefined, {}), /vai CHỦ CSDL .* mà không khai/);
  assert.doesNotThrow(() => kiemVaiDaNap(undefined, { BIZCITY_TEST_VAI: VAI_CHU }));
  assert.throws(() => kiemVaiDaNap('oc_app', { BIZCITY_TEST_VAI: VAI_CHU }), /đã nạp DB_SET_ROLE=oc_app/);
  assert.doesNotThrow(() => kiemVaiDaNap('oc_app', { DB_SET_ROLE: 'oc_app' }));
  assert.throws(() => kiemVaiDaNap('oc_app', { DB_SET_ROLE: 'vai_khac' }), /khác vai khai/);
});
