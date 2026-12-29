// [2026-12-29 10:32 AM Johnny Chu - Chu Hoàng Anh] OB03-R3 G4 — core.meta.entities nêu quyền theo thao tác (access) của collection khai access, để màn sửa luật hiện từng thao tác.
//   Trước: entityMeta chỉ có permissions read / write, nên màn không biết thao tác nào gắn quyền nào. Thêm trường tuỳ chọn, không đổi entityMeta (api-surface 0 phá vỡ).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, themDonVi, nguoi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_ob03_g4');
const { runAction } = url ? await import('../dist/core/actions.js') : {};
const E = await import('../dist/entity/entity.js');
const { db } = url ? await import('../dist/db/client.js') : {};
after(async () => { await db?.destroy(); });

const fields = { title: E.field.text('Tiêu đề'), branch: E.field.text('Chi nhánh', { optional: true }), ngay: E.field.date('Ngày chứng từ', { optional: true }) };
const base = { label: 'Phiếu thử', class: 'record', storage: { table: 'obg4_phieu' }, lifecycle: 'archive', fields };
E.defineCollection({ ...base, key: 'obg4.phieu', access: { list: 'obg4:list', view: 'obg4:view', create: 'obg4:create', delete: 'obg4:archive', place: { branch: 'branch' }, docDate: 'ngay', createdAt: 'created_at' } });
E.defineEntity({ ...base, key: 'obg4.cu', storage: { table: 'obg4_cu' }, permissions: { read: 'obg4:view', write: 'obg4:write' } });

test('entityMeta giữ nguyên chữ ký: không thêm access', () => {
  assert.equal('access' in E.entityMeta(E.getEntity('obg4.phieu')), false);
});

test('core.meta.entities: collection khai access có access theo thao tác; thực thể cũ không có', { skip }, async () => {
  const t = await themDonVi(url, 'g4-1');
  const r = await runAction(E.entitiesMetaAction, {}, { auth: nguoi(t, 1, 'obg4:view'), requestId: 'r-g4-1' });
  const by = Object.fromEntries(r.data.entities.map((e) => [e.key, e]));
  assert.deepEqual(by['obg4.phieu'].access, { list: 'obg4:list', view: 'obg4:view', create: 'obg4:create', update: null, delete: 'obg4:archive', place: { branch: 'branch' }, docDate: 'ngay' });
  assert.equal('access' in by['obg4.cu'], false);
  // không lộ cột / bảng: createdAt là tên cột, không nêu
  assert.equal(JSON.stringify(by['obg4.phieu']).includes('created_at'), false);
  assert.equal(JSON.stringify(by['obg4.phieu']).includes('obg4_phieu'), false);
});
