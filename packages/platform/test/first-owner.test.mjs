// [2026-12-27 01:35 PM Johnny Chu - Chu Hoàng Anh] L-257 — tài khoản chủ đầu tiên lúc triển khai (createFirstOwner, `bizcity owner create`) trên Postgres thật, vai migration (chủ bảng):
//   luật thuần decideFirstOwner (vector), đơn vị không có ⇒ NOT_FOUND, tạo được một lần ⇒ đăng nhập bằng mật khẩu tạm bắt đổi, lần hai ⇒ CONFLICT,
//   email trùng ⇒ CONFLICT, đơn vị khác có quản trị không chặn đơn vị này, email sai ⇒ VALIDATION; mật khẩu không lưu rõ.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_first_owner');
const F = await import('../dist/core/first-owner.js');
const { verifyPassword, hashPassword } = await import('../dist/core/security/password.js');
const { db, closeDb } = await import('../dist/db/client.js');

let admin, tA, tB;
const q = (s, v) => admin.query(s, v);
const errOf = async (p) => { try { await p; } catch (e) { return { code: e.code, reason: e.details?.reason, field: e.details?.field }; } assert.fail('phải bị từ chối'); };

test('luật thuần: đơn vị → quản trị có sẵn → email; null ⇒ tạo', () => {
  const v = [
    [{ tenantFound: false, activeAdmins: 0, emailTaken: false }, 'TENANT_NOT_FOUND'],
    [{ tenantFound: false, activeAdmins: 3, emailTaken: true }, 'TENANT_NOT_FOUND'],
    [{ tenantFound: true, activeAdmins: 1, emailTaken: false }, 'FIRST_OWNER_EXISTS'],
    [{ tenantFound: true, activeAdmins: 1, emailTaken: true }, 'FIRST_OWNER_EXISTS'],
    [{ tenantFound: true, activeAdmins: 0, emailTaken: true }, 'USER_EMAIL_TAKEN'],
    [{ tenantFound: true, activeAdmins: 0, emailTaken: false }, null],
  ];
  for (const [s, want] of v) assert.equal(F.decideFirstOwner(s), want, JSON.stringify(s));
});

before(async () => {
  if (!url) return;
  tA = await themDonVi(url, 'dv-a');
  tB = await themDonVi(url, 'dv-b');
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  await q("UPDATE tenants SET name = 'Cửa hàng A' WHERE id = $1", [tA]);
  // dv-b đã có chủ và một nhân viên — không được ảnh hưởng dv-a
  await q("INSERT INTO users (tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, 'chu@b.vn', 'Chủ B', $2, 'owner', now())", [tB, await hashPassword('Chu-don-vi-B-5')]);
  // dv-a có một người KHÔNG phải quản trị (đã có email nv@a.vn)
  await q("INSERT INTO users (tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, 'nv@a.vn', 'Nhân viên A', $2, 'nhan_vien', now())", [tA, await hashPassword('Nhan-vien-A-77')]);
});
after(async () => { await admin?.end(); await closeDb?.(); });

test('đơn vị không có ⇒ NOT_FOUND (TENANT_NOT_FOUND), không ghi gì', { skip }, async () => {
  const before = (await q('SELECT count(*)::int AS n FROM users')).rows[0].n;
  const e = await errOf(F.createFirstOwner(db, { tenantCode: 'khong-co', email: 'chu@x.vn', fullName: 'Chủ', by: 'cli:test' }));
  assert.equal(e.code, 'NOT_FOUND');
  assert.equal(e.reason, 'TENANT_NOT_FOUND');
  assert.equal((await q('SELECT count(*)::int AS n FROM users')).rows[0].n, before);
});

test('email trùng người đã có (không phải quản trị) ⇒ CONFLICT USER_EMAIL_TAKEN; email sai ⇒ VALIDATION', { skip }, async () => {
  const e = await errOf(F.createFirstOwner(db, { tenantCode: 'dv-a', email: ' NV@a.vn ', fullName: 'Chủ A', by: 'cli:test' }));
  assert.deepEqual([e.code, e.reason], ['CONFLICT', 'USER_EMAIL_TAKEN']);
  const v = await errOf(F.createFirstOwner(db, { tenantCode: 'dv-a', email: 'khong-phai-email', fullName: 'Chủ A', by: 'cli:test' }));
  assert.deepEqual([v.code, v.field], ['VALIDATION_ERROR', 'email']);
});

test('tạo chủ đầu tiên: vai owner, mật khẩu tạm bắt đổi, không lưu rõ; đơn vị khác có chủ không chặn', { skip }, async () => {
  const r = await F.createFirstOwner(db, { tenantCode: 'dv-a', email: 'Chu@A.vn', fullName: '  Chủ cửa hàng A ', by: 'cli:test' });
  assert.equal(r.email, 'chu@a.vn');
  assert.equal(r.role, 'owner');
  assert.equal(r.tenantId, String(tA));
  assert.match(r.temporaryPassword, /^[a-z2-9]{5}(-[a-z2-9]{1,5})+$/);
  const u = (await q('SELECT tenant_id, full_name, role, password_hash, must_change_password, invited_by, is_active FROM users WHERE id = $1', [r.userId])).rows[0];
  assert.equal(String(u.tenant_id), String(tA));
  assert.equal(u.full_name, 'Chủ cửa hàng A');
  assert.equal(u.role, 'owner');
  assert.equal(u.must_change_password, true);
  assert.equal(u.invited_by, 'cli:test');
  assert.equal(u.is_active, true);
  assert.ok(!u.password_hash.includes(r.temporaryPassword), 'không lưu mật khẩu rõ');
  assert.equal(await verifyPassword(r.temporaryPassword, u.password_hash), true);
});

test('lần hai ⇒ CONFLICT FIRST_OWNER_EXISTS (thêm người sau bằng core.users.create), không ghi thêm', { skip }, async () => {
  const n = (await q('SELECT count(*)::int AS n FROM users WHERE tenant_id = $1', [tA])).rows[0].n;
  const e = await errOf(F.createFirstOwner(db, { tenantCode: 'dv-a', email: 'chu2@a.vn', fullName: 'Chủ hai', by: 'cli:test' }));
  assert.deepEqual([e.code, e.reason], ['CONFLICT', 'FIRST_OWNER_EXISTS']);
  assert.equal((await q('SELECT count(*)::int AS n FROM users WHERE tenant_id = $1', [tA])).rows[0].n, n);
  const b = await errOf(F.createFirstOwner(db, { tenantCode: 'dv-b', email: 'moi@b.vn', fullName: 'Chủ mới B', by: 'cli:test' }));
  assert.equal(b.reason, 'FIRST_OWNER_EXISTS');
});
