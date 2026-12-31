// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 03:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — cây đơn vị catalog cấp cổng MASTERDATA cho lõi: đường dẫn mã từ gốc (nối bằng \), chi nhánh và mọi nút trong cây con,
//   kho ⇒ chi nhánh của nó; đơn vị khác không lộ. core.roles.assign: id nơi không có ở đơn vị (hoặc sai loại) ⇒ NOT_FOUND, không ghi gì.
//   App đã có nhà cấp MASTERDATA riêng ⇒ catalog không thay.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, nguoi, ma, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_catalog_orgscope');
const C = await import('../dist/index.js');
const PARTS = ['organization', 'warehouse'];
if (url) {
  const { runMigrations } = await import('../../platform/dist/db/migrate.js');
  const { PLATFORM_MIGRATIONS_DIR } = await import('../../platform/dist/db/paths.js');
  await runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...C.catalogMigrationSources(PARTS)] });
  const g = new pg.Client({ connectionString: url }); await g.connect();
  try { await g.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app'); } finally { await g.end(); }
}
const { runAction } = await import('../../platform/dist/core/actions.js');
const { db } = await import('../../platform/dist/db/client.js');
const { masterdataFor, MASTERDATA } = await import('../../platform/dist/core/masterdata-port.js');
const { clearPorts, hasPort, providePort } = await import('../../platform/dist/core/ports.js');
const { rolesAssignAction } = await import('../../platform/dist/core/role-actions.js');
const { PERMISSIONS, listModulePermissions } = await import('../../platform/dist/core/auth.js');
const { trongDonVi } = await import('../../platform/test/_csdl.mjs');

let t1, t2, c, tree;
let k = 0;
const goi = (def, input, auth) => runAction(def, input, { auth, requestId: `r-os-${++k}`, idempotencyKey: `os-khoa-${String(k).padStart(4, '0')}` });
const chu = (t = t1) => nguoi(t, 1, 'catalog:read', 'catalog:write');
const data = async (def, input, auth = chu()) => (await goi(def, input, auth)).data;
const scopes = (t, ids) => trongDonVi(db, t, (trx) => masterdataFor(trx, t, 'test').orgScopes({ branch: [], warehouse: [], orgUnit: [], ...ids }));
const quanTri = () => ({ ...nguoi(t1, 1, ...PERMISSIONS, ...listModulePermissions().map((p) => p.key)), role: 'owner' });
const { registerRoles } = await import('../../platform/dist/core/roles.js');
registerRoles('os', [{ key: 'xem_noi', label: 'Xem một nơi', permissions: ['catalog:read'] }]);
const gan = (type, id) => goi(rolesAssignAction, { id: '2', role: 'xem_noi', scope: { type, id }, reason: 'Xem một nơi' }, quanTri());

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'os-1'); t2 = await themDonVi(url, 'os-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role) VALUES (1, $1, 'chu@os.vn', 'Chủ', 'x', 'owner'), (2, $1, 'xem@os.vn', 'Xem', 'x', 'viewer')", [t1]);
  clearPorts();
  assert.equal(hasPort(MASTERDATA), false);
  C.catalogModule({ instance: 'os-thu', parts: PARTS });
  const pn = await data(C.createOrgUnit, { kind: 'legal_entity', code: 'CTY', name: 'Công ty' });
  const cn1 = await data(C.createOrgUnit, { kind: 'branch', code: 'CN1', name: 'Chi nhánh 1', parent_id: pn.id });
  const cn2 = await data(C.createOrgUnit, { kind: 'branch', code: 'CN2', name: 'Chi nhánh 2', parent_id: pn.id });
  const pb = await data(C.createOrgUnit, { kind: 'department', code: 'PB1', name: 'Phòng 1', parent_id: cn1.id });
  const kho = await data(C.createWarehouse, { code: 'KHO-1', name: 'Kho 1', org_unit_id: cn1.id });
  const khac = await data(C.createOrgUnit, { kind: 'legal_entity', code: 'CTY-B', name: 'B' }, chu(t2));
  tree = { pn: pn.id, cn1: cn1.id, cn2: cn2.id, pb: pb.id, kho: kho.id, khac: khac.id };
});
after(async () => { await c?.end(); await db.destroy(); });

test('MASTERDATA của catalog: đường dẫn mã từ gốc, chi nhánh + mọi nút trong cây con, kho ⇒ chi nhánh; id lạ / đơn vị khác không có khoá', { skip }, async () => {
  const { pn, cn1, cn2, pb, kho, khac } = tree;
  const r = await scopes(t1, { branch: [cn1, pb], warehouse: [kho], orgUnit: [pn, cn1, pb, khac, '01JH0000000000000000000000'] });
  assert.deepEqual(r.branch, { [cn1]: { code: 'CN1', path: 'CTY\\CN1' } }, 'phòng ban không phải chi nhánh');
  assert.deepEqual(r.warehouse, { [kho]: { branchId: cn1, branchCode: 'CN1' } });
  assert.deepEqual(Object.keys(r.orgUnit).sort(), [pn, cn1, pb].sort(), 'id lạ và đơn vị khác không có khoá');
  assert.equal(r.orgUnit[pn].path, 'CTY');
  assert.deepEqual([...r.orgUnit[pn].branchIds].sort(), [cn1, cn2].sort());
  assert.deepEqual([...r.orgUnit[pn].unitIds].sort(), [pn, cn1, cn2, pb].sort());
  assert.deepEqual(r.orgUnit[cn1], { code: 'CN1', path: 'CTY\\CN1', branchIds: [cn1], branchCodes: ['CN1'], unitIds: [cn1, pb].sort() });
  assert.deepEqual(r.orgUnit[pb], { code: 'PB1', path: 'CTY\\CN1\\PB1', branchIds: [], branchCodes: [], unitIds: [pb] });
  assert.deepEqual((await scopes(t2, { orgUnit: [pn] })).orgUnit, {}, 'RLS + tenant_id: đơn vị khác không thấy');
});

test('core.roles.assign: nơi có thật ở đơn vị ⇒ gán; id lạ, sai loại, của đơn vị khác ⇒ NOT_FOUND, không ghi gì (hỏi qua cổng MASTERDATA đang lắp)', { skip }, async () => {
  const { pn, cn1, pb, kho, khac } = tree;
  assert.equal(await ma(gan('org_unit', pb)), 'OK');
  assert.equal(await ma(gan('branch', cn1)), 'OK');
  assert.equal(await ma(gan('warehouse', kho)), 'OK');
  const n0 = (await c.query('SELECT count(*)::int n FROM user_role_assignments')).rows[0].n;
  assert.equal(await ma(gan('org_unit', '01JH0000000000000000000000')), 'NOT_FOUND', 'id lạ');
  assert.equal(await ma(gan('branch', pb)), 'NOT_FOUND', 'phòng ban không phải chi nhánh');
  assert.equal(await ma(gan('warehouse', pn)), 'NOT_FOUND', 'không phải kho');
  assert.equal(await ma(gan('org_unit', khac)), 'NOT_FOUND', 'đơn vị khác');
  assert.equal((await c.query('SELECT count(*)::int n FROM user_role_assignments')).rows[0].n, n0, 'không ghi gì');
});

test('app đã có nhà cấp MASTERDATA riêng ⇒ catalog không thay', { skip }, async () => {
  clearPorts();
  const mine = () => ({ async orgScopes() { return { branch: {}, warehouse: {}, orgUnit: { riêng: { code: 'R', path: 'R', branchIds: [], branchCodes: [] } } }; } });
  providePort(MASTERDATA, mine);
  C.catalogModule({ instance: 'os-thu', parts: PARTS });
  assert.deepEqual(Object.keys((await scopes(t1, { orgUnit: [tree.pn] })).orgUnit), ['riêng']);
});
