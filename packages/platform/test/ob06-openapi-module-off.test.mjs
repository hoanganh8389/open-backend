// [2026-12-28 05:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB06 — tài liệu OpenAPI không nêu action của module đã tắt ở đơn vị hoặc không nạp (cùng luật MODULE_DISABLED của runAction / MCP).
//   Tệp riêng: gateModule / markModulesUnloaded là trạng thái chung của tiến trình.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { z } from 'zod';
import { csdlMoi, themDonVi, nguoi, ma, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob06_module_off');
const { defineAction, registerActions, runAction } = await import('../dist/core/actions.js');
const M = await import('../dist/core/module-registry.js');
const O = await import('../dist/core/openapi.js');
const { db } = await import('../dist/db/client.js');

const out = z.object({ id: z.string() });
const mk = (id, path) => defineAction({
  id, title: id, permission: 'public', effect: 'read', idempotency: 'natural',
  input: z.object({}), output: out, expose: { http: { method: 'GET', path } }, async handler() { return { id }; },
});
const banHang = mk('ban-hang.don.xem', '/api/v1/ban-hang/don');
const khoHang = mk('kho-hang.ton.xem', '/api/v1/kho-hang/ton');
const nhap = mk('nhap-thu.phieu.xem', '/api/v1/nhap-thu/phieu');

let tA, tB, c;
before(async () => {
  registerActions([banHang, khoHang, nhap, O.openApiMetaAction]);
  M.gateModule('ban-hang'); M.gateModule('kho-hang');
  M.markModulesUnloaded(['nhap-thu']);
  if (!url) return;
  tA = await themDonVi(url, 'mo-a'); tB = await themDonVi(url, 'mo-b');
  c = new pg.Client({ connectionString: url }); await c.connect();
  await c.query("INSERT INTO tenant_modules (tenant_id, module_key, enabled, changed_by) VALUES ($1, 'ban-hang', false, 'test')", [tA]);
});
after(async () => { M.resetGatedModules(); await c?.end(); await db.destroy(); });

const paths = (doc) => Object.keys(doc.paths).sort();

test('buildOpenApi: offModules ẩn action theo khoá module (tiền tố mã action)', () => {
  const v = { can: () => true, signedIn: true };
  assert.deepEqual(paths(O.buildOpenApi([banHang, khoHang], v)), ['/api/v1/ban-hang/don', '/api/v1/kho-hang/ton']);
  assert.deepEqual(paths(O.buildOpenApi([banHang, khoHang], { ...v, offModules: new Set(['ban-hang']) })), ['/api/v1/kho-hang/ton']);
  assert.equal(O.openApiVisible(banHang, { ...v, offModules: new Set(['ban']) }), true, 'khớp nguyên khoá, không khớp tiền tố chuỗi');
});

test('core.meta.openapi trên Postgres: đơn vị tắt module ⇒ không thấy; đơn vị khác vẫn thấy; module không nạp ⇒ ẩn ở mọi nơi, kể cả khách', { skip }, async () => {
  const goi = async (auth, id) => (await runAction(O.openApiMetaAction, {}, { auth, requestId: `r-mo-${id}` })).data;
  const a = paths(await goi(nguoi(tA, 1), 'a'));
  assert.ok(!a.includes('/api/v1/ban-hang/don'), 'ban-hang tắt ở đơn vị A');
  assert.ok(a.includes('/api/v1/kho-hang/ton'));
  assert.ok(!a.includes('/api/v1/nhap-thu/phieu'), 'nhap-thu không nạp');
  const b = paths(await goi(nguoi(tB, 2), 'b'));
  assert.ok(b.includes('/api/v1/ban-hang/don') && b.includes('/api/v1/kho-hang/ton'), 'đơn vị B không tắt gì');
  assert.ok(!b.includes('/api/v1/nhap-thu/phieu'));
  const khach = paths(await goi(undefined, 'k'));
  assert.ok(!khach.includes('/api/v1/nhap-thu/phieu'), 'khách: module không nạp vẫn ẩn');
  assert.ok(khach.includes('/api/v1/ban-hang/don'), 'khách không có đơn vị ⇒ chỉ áp tập không nạp');
  // đối chứng: cùng luật với runAction — action ẩn khỏi tài liệu đúng là action bị chặn khi gọi
  assert.equal(await ma(runAction(banHang, {}, { auth: nguoi(tA, 1), requestId: 'r-mo-goi-a' })), 'MODULE_DISABLED');
  assert.equal(await ma(runAction(banHang, {}, { auth: nguoi(tB, 2), requestId: 'r-mo-goi-b' })), 'OK');
});
