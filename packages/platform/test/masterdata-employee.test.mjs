// [2026-12-31 01:06 PM Johnny Chu - Chu Hoàng Anh] APR100-B2 (F6) — cổng masterdata.employee trên bảng mẫu của host: tạo / đổi tên / đổi trạng thái giữ trường khác; không đủ quyền, action đọc,
//   khác đơn vị, action hỏng ⇒ không ghi gì; host không cấp ⇒ CAPABILITY_MISSING.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { sql } from 'kysely';
import pg from 'pg';
import { csdlMoi, themDonVi, nguoi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_md_employee');
const { MASTERDATA_EMPLOYEE_PORT: KEY } = await import('@bizcity/contracts');
const { provideEmployeeMaster } = await import('../dist/core/masterdata-employee.js');
const { clearPorts } = await import('../dist/core/ports.js');
const { defineAction, runAction } = await import('../dist/core/actions.js');
const { db } = await import('../dist/db/client.js');

let t1; let t2; let owner;
const backend = {
  read: async (c, code) => { const r = (await sql`SELECT code, name, active FROM demo_employees WHERE tenant_id = ${c.tenantId}::bigint AND code = ${code}`.execute(c.tx)).rows[0]; return r ? { ...r } : null; },
  write: async (c, n) => { await sql`INSERT INTO demo_employees (tenant_id, code, name, active) VALUES (${c.tenantId}::bigint, ${n.code}, ${n.name}, ${n.active})
    ON CONFLICT (tenant_id, code) DO UPDATE SET name = EXCLUDED.name, active = EXCLUDED.active`.execute(c.tx); },
};
const act = (id, effect, handler) => defineAction({ id, title: id, permission: effect === 'write' ? 'documents:write' : 'documents:read', effect, idempotency: 'natural',
  ...(effect === 'write' ? { sideEffects: ['masterdata'] } : {}), input: z.object({}).passthrough(), output: z.unknown(), expose: {}, handler });
const save = act('nhan-su.nhan-vien.save', 'write', (ctx, i) => ctx.port(KEY).save(i));
const saveThenFail = act('nhan-su.nhan-vien.hong', 'write', async (ctx, i) => { await ctx.port(KEY).save(i); throw new Error('hỏng sau khi ghi'); });
const readSave = act('nhan-su.nhan-vien.xem', 'read', (ctx, i) => ctx.port(KEY).save(i));
const get = act('nhan-su.nhan-vien.get', 'read', (ctx, i) => ctx.port(KEY).get(i.code));
let k = 0;
const run = (def, input, { tenant = t1, perms = ['documents:write', 'documents:read', 'users:write'] } = {}) =>
  runAction(def, input, { auth: nguoi(tenant, 1, ...perms), requestId: `r-${++k}`, idempotencyKey: `khoa-md-emp-${k}` });
const rows = async () => (await owner.query('SELECT tenant_id::text AS t, code, name, active, note FROM demo_employees ORDER BY tenant_id, code')).rows;
const val = (r) => r.data;

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'md-emp-1'); t2 = await themDonVi(url, 'md-emp-2');
  owner = new pg.Pool({ connectionString: url });
  await owner.query(`CREATE TABLE demo_employees (tenant_id bigint NOT NULL, code text NOT NULL, name text NOT NULL, active boolean NOT NULL, note text NOT NULL DEFAULT 'ghi chú của chủ', PRIMARY KEY (tenant_id, code));
    GRANT SELECT, INSERT, UPDATE ON demo_employees TO PUBLIC`);
  clearPorts(); provideEmployeeMaster(backend, 'users:write'); // 'users:write' đứng thay quyền danh mục của host
});
after(async () => { await owner?.end(); await db.destroy(); });

test('tạo, đổi tên, ngừng dùng: chỉ tên và trạng thái đổi; ghi lại y hệt ⇒ unchanged', { skip }, async () => {
  assert.deepEqual(val(await run(save, { code: ' NV1 ', name: 'An' })), { record: { code: 'NV1', name: 'An', active: true }, outcome: 'created' });
  await owner.query("UPDATE demo_employees SET note = 'giữ nguyên' WHERE code = 'NV1'");
  assert.equal(val(await run(save, { code: 'NV1', name: 'An B' })).outcome, 'updated');
  assert.deepEqual(val(await run(save, { code: 'NV1', active: false })).record, { code: 'NV1', name: 'An B', active: false });
  assert.equal(val(await run(save, { code: 'NV1', active: false })).outcome, 'unchanged');
  assert.deepEqual(await rows(), [{ t: String(t1), code: 'NV1', name: 'An B', active: false, note: 'giữ nguyên' }]);
});

test('chỉ đổi trạng thái ⇒ tên đang có của chủ giữ nguyên từng ký tự', { skip }, async () => {
  await owner.query("INSERT INTO demo_employees (tenant_id, code, name, active) VALUES ($1, 'NV0', ' Tên có dấu cách ', true)", [t1]);
  assert.deepEqual(val(await run(save, { code: 'NV0', active: false })).record, { code: 'NV0', name: ' Tên có dấu cách ', active: false });
  await owner.query("DELETE FROM demo_employees WHERE code = 'NV0'");
});

test('không có quyền danh mục của host ⇒ FORBIDDEN dù có quyền của module; đọc thì được', { skip }, async () => {
  const perms = ['documents:write', 'documents:read'];
  await assert.rejects(run(save, { code: 'NV2', name: 'Bình' }, { perms }), (e) => e.code === 'FORBIDDEN');
  assert.equal(val(await run(get, { code: 'NV1' }, { perms })).name, 'An B');
  assert.equal((await rows()).length, 1);
});

test('action đọc gọi save ⇒ từ chối; action hỏng sau khi ghi ⇒ hoàn tác; mã mới thiếu tên ⇒ VALIDATION_ERROR', { skip }, async () => {
  await assert.rejects(run(readSave, { code: 'NV3', name: 'C' }));
  await assert.rejects(run(saveThenFail, { code: 'NV3', name: 'C' }));
  await assert.rejects(run(save, { code: 'NV3' }), (e) => e.code === 'VALIDATION_ERROR');
  await assert.rejects(run(save, { code: '  ', name: 'C' }), (e) => e.code === 'VALIDATION_ERROR');
  assert.equal((await rows()).length, 1);
});

test('đơn vị khác không thấy mã, tạo mã trùng tên khoá thì là bản ghi riêng', { skip }, async () => {
  assert.equal(val(await run(get, { code: 'NV1' }, { tenant: t2 })), null);
  assert.equal(val(await run(save, { code: 'NV1', name: 'Người khác' }, { tenant: t2 })).outcome, 'created');
  assert.deepEqual((await rows()).map((r) => r.name).sort(), ['An B', 'Người khác']);
});

test('host không cấp cổng ⇒ CAPABILITY_MISSING, không ghi', { skip }, async () => {
  clearPorts();
  await assert.rejects(run(save, { code: 'NV9', name: 'D' }), (e) => e.code === 'CAPABILITY_MISSING');
  assert.equal((await rows()).length, 2);
});
