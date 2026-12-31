// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 03:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — 0043: định danh phạm vi của lần gán vai / ghế là CHỮ (id số cũ và ULID của cây đơn vị catalog cùng đi được).
//   Bản cài đang có dữ liệu (ở 0040, cột bigint) nâng lên 0043: giá trị cũ ra đúng chữ ('5' vẫn là '5'); chỉ mục "một lần gán đang mở" và trigger chỉ-thêm vẫn giữ;
//   quay lui khi còn id không phải số ⇒ dừng, nêu lý do (không cắt dữ liệu); quay lui rồi áp lại ⇒ như cũ.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import pg from 'pg';
import { csdlMoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_org_scope_id');
const UP = readFileSync(new URL('../db/migrations/0043_platform_pham_vi_chu.sql', import.meta.url), 'utf8');
const DOWN = readFileSync(new URL('../db/migrations/down/0043_platform_pham_vi_chu.sql', import.meta.url), 'utf8');
const ULID = '01JH0000000000000000000ABC';
let c;
const q = (s, v) => c.query(s, v);
const typeOf = async (table, col) => (await q('SELECT data_type FROM information_schema.columns WHERE table_name = $1 AND column_name = $2', [table, col])).rows[0]?.data_type;
const err = async (p) => { try { await p; return 'OK'; } catch (e) { return e.code; } };
const assign = (id, scopeType, scopeId) => q(`INSERT INTO user_role_assignments (tenant_id, user_id, role, scope_type, scope_id, reason, granted_by) VALUES (1, $1, 'viewer', $2, $3, 'thử phạm vi', 'user:1')`, [id, scopeType, scopeId]);
const seatTask = (scopeType, scopeId) => q(`INSERT INTO entity_tasks (tenant_id, ref, title, created_by, seat_role, seat_scope_type, seat_scope_id) VALUES (1, 'core.duty:1', 'việc', 'user:1', 'viewer', $1, $2)`, [scopeType, scopeId]);

before(async () => {
  if (skip) return;
  c = new pg.Client({ connectionString: url }); await c.connect();
  await q("INSERT INTO tenants (id, code, name) VALUES (1, 't1', 't1')");
  await q("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role) VALUES (1, 1, 'u1@x.vn', 'U1', 'x', 'owner'), (2, 1, 'u2@x.vn', 'U2', 'x', 'viewer'), (3, 1, 'u3@x.vn', 'U3', 'x', 'viewer')");
});
after(async () => { await c?.end(); });

test('0043: scope_id và seat_scope_id là chữ; id số và ULID đều nhận, khuôn lạ bị chặn', { skip }, async () => {
  assert.equal(await typeOf('user_role_assignments', 'scope_id'), 'text');
  assert.equal(await typeOf('entity_tasks', 'seat_scope_id'), 'text');
  assert.equal(await err(assign(2, 'org_unit', ULID)), 'OK');
  assert.equal(await err(seatTask('org_unit', ULID)), 'OK');
  assert.equal(await err(assign(2, 'branch', 'có dấu cách')), '23514', 'khuôn id phạm vi');
  assert.equal(await err(assign(2, 'branch', 'x'.repeat(65))), '23514', 'quá 64 ký tự');
  assert.equal(await err(seatTask('branch', 'a/b')), '23514', 'khuôn id ghế');
});

test('bản cài có dữ liệu ở 0040 nâng lên 0043: giá trị cũ ra đúng chữ, chỉ mục mở + trigger chỉ-thêm vẫn giữ', { skip }, async () => {
  await q("DELETE FROM entity_tasks WHERE seat_scope_id !~ '^[0-9]+$'");
  // còn id ULID ⇒ quay lui dừng, nêu lý do; dữ liệu nguyên vẹn
  await q('BEGIN'); await assert.rejects(q(DOWN), /0043 down.*không phải số/); await q('ROLLBACK');
  assert.equal(await typeOf('user_role_assignments', 'scope_id'), 'text');
  // bỏ dòng ULID (thu hồi không đủ: quay lui nhìn cả lịch sử) — chỉ trong CSDL thử, bỏ trigger chỉ-thêm tạm thời
  await q('ALTER TABLE user_role_assignments DISABLE TRIGGER USER'); await q("DELETE FROM user_role_assignments WHERE scope_id !~ '^[0-9]+$'"); await q('ALTER TABLE user_role_assignments ENABLE TRIGGER USER');
  await q(DOWN);
  assert.equal(await typeOf('user_role_assignments', 'scope_id'), 'bigint', 'quay lui về bigint');
  assert.equal(await typeOf('entity_tasks', 'seat_scope_id'), 'bigint');
  // dữ liệu như bản cài ở 0040
  await assign(2, 'branch', 5); await assign(2, 'tenant', null); await assign(3, 'warehouse', 123456789012345);
  await seatTask('branch', 7);
  await q(UP);
  assert.deepEqual((await q("SELECT user_id::int, scope_type, scope_id FROM user_role_assignments ORDER BY id")).rows,
    [{ user_id: 2, scope_type: 'branch', scope_id: '5' }, { user_id: 2, scope_type: 'tenant', scope_id: null }, { user_id: 3, scope_type: 'warehouse', scope_id: '123456789012345' }]);
  assert.deepEqual((await q('SELECT seat_scope_id FROM entity_tasks')).rows, [{ seat_scope_id: '7' }]);
  assert.equal(await err(assign(2, 'branch', '5')), '23505', 'trùng lần gán đang mở (cùng chữ)');
  assert.equal(await err(assign(2, 'tenant', null)), '23505', 'trùng lần gán cả đơn vị (NULL)');
  assert.equal(await err(assign(2, 'branch', '05')), 'OK', 'chữ khác ⇒ lần gán khác');
  assert.equal(await err(q("UPDATE user_role_assignments SET scope_id = '6' WHERE scope_id = '5'")), '23000', 'trigger chỉ-thêm');
  const before = (await q('SELECT count(*)::int n FROM user_role_assignments')).rows[0].n;
  // áp lại 0043 vô hại; quay lui rồi áp lại vẫn đúng dữ liệu
  await q(UP);
  await q('ALTER TABLE user_role_assignments DISABLE TRIGGER USER'); await q("DELETE FROM user_role_assignments WHERE scope_id = '05'"); await q('ALTER TABLE user_role_assignments ENABLE TRIGGER USER');
  await q(DOWN); await q(UP);
  assert.equal((await q('SELECT count(*)::int n FROM user_role_assignments')).rows[0].n, before - 1);
  assert.deepEqual((await q("SELECT scope_id FROM user_role_assignments WHERE scope_type = 'warehouse'")).rows, [{ scope_id: '123456789012345' }]);
  assert.equal(await typeOf('user_role_assignments', 'scope_id'), 'text');
});
