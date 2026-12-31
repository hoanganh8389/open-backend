// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — mẫu templates/tarball-app trên lõi hiện tại + cây đơn vị catalog THẬT: hello.note đặt ở một đơn vị (unit),
//   người vai chính 'member' (không quyền) được giao 'viewer' cho đơn vị A ⇒ chỉ thấy ghi chú của A (J05 own-scope), đọc ghi chú của B ⇒ 403 không lộ (other-scope-refused),
//   trường secret vẫn che với người chỉ đọc và ghi secret bị từ chối (protected-field-refused); chủ thấy hết. Mã của mẫu nạp nguyên (móc resolve chỉ trỏ @bizcity/* về gói trong repo).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import pg from 'pg';
import { csdlMoi, themDonVi, nguoi, ma, skip } from '../../platform/test/_csdl.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const map = { '@bizcity/module-sdk': 'packages/module-sdk/dist/index.js', '@bizcity/server': 'packages/server/dist/index.js' };
const urls = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, pathToFileURL(path.join(REPO, v)).href]));
register(`data:text/javascript,${encodeURIComponent(`const U = ${JSON.stringify(urls)}; export async function resolve(s, c, n) { return U[s] ? { url: U[s], shortCircuit: true } : n(s, c); }`)}`);

process.env.DB_SET_ROLE = 'oc_app';
const url = await csdlMoi('oc_t_catalog_tpl_units');
const C = await import('../dist/index.js');
if (url) {
  const { runMigrations } = await import('../../platform/dist/db/migrate.js');
  const { PLATFORM_MIGRATIONS_DIR } = await import('../../platform/dist/db/paths.js');
  await runMigrations(() => {}, { connectionString: url, sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...C.catalogMigrationSources(['organization']), { name: 'tarball-app', dir: path.join(TPL, 'migrations') }] });
  const g = new pg.Client({ connectionString: url }); await g.connect();
  try { await g.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app'); } finally { await g.end(); }
}
await import(pathToFileURL(path.join(TPL, 'roles.mjs')).href);
const hello = (await import(pathToFileURL(path.join(TPL, 'modules', 'hello', 'module.mjs')).href)).default;
const act = (id) => hello.actions.find((a) => a.id === id);
const { runAction } = await import('../../platform/dist/core/actions.js');
const { db } = await import('../../platform/dist/db/client.js');
const { clearPorts } = await import('../../platform/dist/core/ports.js');
const { rolesAssignAction } = await import('../../platform/dist/core/role-actions.js');
const { PERMISSIONS, listModulePermissions } = await import('../../platform/dist/core/auth.js');

let t1, c, k = 0;
const ids = {};
const goi = (def, input, auth) => runAction(def, input, { auth, requestId: `r-tpl-${++k}`, idempotencyKey: `tpl-khoa-${String(k).padStart(4, '0')}` });
const chu = () => ({ ...nguoi(t1, 1, ...PERMISSIONS, ...listModulePermissions().map((p) => p.key)), role: 'owner', roles: ['owner'] });
const thanhVien = () => ({ ...nguoi(t1, 2), role: 'member', roles: ['member'] }); // vai chính không quyền: auth.permissions rỗng như bản thật
const tieuDe = async (auth) => (await goi(act('hello.note.list'), { count: 'exact' }, auth)).data.data.map((r) => r.title).sort();

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'tpl-1');
  c = new pg.Client({ connectionString: url }); await c.connect();
  await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role) VALUES (1, $1, 'chu@tpl.vn', 'Chủ', 'x', 'owner'), (2, $1, 'tv@tpl.vn', 'Thành viên', 'x', 'member')", [t1]);
  clearPorts();
  C.catalogModule({ instance: 'tpl-thu', parts: ['organization'] });
  const unit = async (kind, code, parent) => (await goi(C.createOrgUnit, { kind, code, name: code, ...(parent ? { parent_id: parent } : {}) }, chu())).data.id;
  ids.cty = await unit('legal_entity', 'CTY'); ids.a = await unit('branch', 'CNA', ids.cty); ids.b = await unit('branch', 'CNB', ids.cty);
  await goi(rolesAssignAction, { id: '2', role: 'viewer', scope: { type: 'org_unit', id: ids.a }, reason: 'Xem ghi chú chi nhánh A' }, chu());
  for (const [n, u] of [['A', ids.a], ['B', ids.b]]) ids[`note${n}`] = (await goi(act('hello.note.create'), { title: `Ghi chú ${n}`, secret: `bí mật ${n}`, unit: u }, chu())).data.id;
});
after(async () => { await c?.end(); await db.destroy(); });

test('mẫu tarball-app: viewer giao cho đơn vị A chỉ thấy ghi chú của A; ghi chú của B ⇒ 403; chủ thấy hết', { skip }, async () => {
  assert.deepEqual(await tieuDe(chu()), ['Ghi chú A', 'Ghi chú B']);
  assert.deepEqual(await tieuDe(thanhVien()), ['Ghi chú A'], 'own-scope');
  assert.equal((await goi(act('hello.note.get'), { id: ids.noteA }, thanhVien())).data.title, 'Ghi chú A');
  assert.equal(await ma(goi(act('hello.note.get'), { id: ids.noteB }, thanhVien())), 'FORBIDDEN', 'other-scope-refused');
  assert.equal(await ma(goi(act('hello.note.create'), { title: 'Không ghi được', unit: ids.a }, thanhVien())), 'FORBIDDEN', 'viewer không ghi');
});

test('mẫu tarball-app: trường secret vẫn che với người chỉ đọc theo đơn vị, ghi secret bị từ chối; chủ đọc được', { skip }, async () => {
  const xem = (await goi(act('hello.note.get'), { id: ids.noteA }, thanhVien())).data;
  assert.notEqual(xem.secret, 'bí mật A', 'người chỉ đọc không thấy giá trị thật');
  assert.equal((await goi(act('hello.note.get'), { id: ids.noteA }, chu())).data.secret, 'bí mật A');
  assert.equal(await ma(goi(act('hello.note.update'), { id: ids.noteA, secret: 'đổi' }, thanhVien())), 'FORBIDDEN');
});
