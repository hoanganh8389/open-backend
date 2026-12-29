// [2026-12-29 02:26 AM Johnny Chu - Chu Hoàng Anh] OB03-R2a-API — #1109 làm api-surface đỏ (EntityDef.access / .permissions thành bắt buộc, entityMeta đổi chữ ký).
//   Sửa không phá: EntityInput / EntityDef / entityMeta / defineEntity giữ chữ ký; khai theo thao tác qua export mới defineCollection (EntityAccessInput).
//   Kiểm: app cũ chỉ import @bizcity/module-sdk, khai permissions { read, write }, đọc def.permissions / entityMeta như trước ⇒ tsc --strict qua; khai không quyền vẫn là lỗi.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const SDK = await import('../../module-sdk/dist/index.js');
const E = await import('../dist/entity/entity.js');

test('SDK xuất defineCollection đúng hàm của Platform', () => {
  assert.equal(SDK.defineCollection, E.defineCollection);
  assert.equal(SDK.defineEntity, E.defineEntity);
});

test('app cũ (permissions read / write) và app mới (access) qua tsc --strict; khai sai kiểu bị bắt', () => {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  const dir = mkdtempSync(path.join(here, '.tmp-ob03-api-'));
  try {
    const sdk = path.relative(dir, path.join(here, '../../module-sdk/dist/index.js')).split(path.sep).join('/');
    const plat = path.relative(dir, path.join(here, '../dist/entity/entity.js')).split(path.sep).join('/');
    writeFileSync(path.join(dir, 'module.ts'), `
import { defineEntity, defineCollection, field, type EntityDef, type EntityInput } from '${sdk}';
import { entityMeta } from '${plat}';
const input: EntityInput = { key: 'cu.quay', label: 'Quầy', class: 'config', storage: { table: 'quay' }, lifecycle: 'archive',
  permissions: { read: 'documents:read', write: 'documents:write' }, fields: { name: field.text('Tên') } };
export const quay: EntityDef = defineEntity(input);
const r: string = quay.permissions.read;               // vẫn bắt buộc như trước
const w: string | undefined = quay.permissions.write;
const m = entityMeta(quay, 'cu');
const p: { read: string; write?: string } = m.permissions;
export const own: EntityDef = { ...quay };              // dựng EntityDef như trước: không thêm thành viên bắt buộc
export const moi: EntityDef = defineCollection({ key: 'moi.quay', label: 'Quầy', class: 'config', storage: { table: 'quay2' }, lifecycle: 'archive',
  access: { list: 'documents:read', view: 'documents:read', create: 'documents:write' }, fields: { name: field.text('Tên') } });
const c: string | null | undefined = moi.access?.update;
// @ts-expect-error — defineEntity vẫn đòi permissions (khai không quyền trước đây cũng là lỗi)
defineEntity({ key: 'x.y', label: 'X', class: 'config', storage: { table: 'x' }, fields: {} });
// @ts-expect-error — defineCollection không nhận permissions
defineCollection({ key: 'x.z', label: 'X', class: 'config', storage: { table: 'x' }, fields: {}, access: { list: 'documents:read', view: 'documents:read' }, permissions: { read: 'documents:read' } });
export { r, w, p, c };
`);
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: 'NodeNext', moduleResolution: 'NodeNext', target: 'ES2022', skipLibCheck: true }, files: ['module.ts'] }));
    const res = spawnSync(process.execPath, [tsc, '-p', path.join(dir, 'tsconfig.json')], { encoding: 'utf8' });
    assert.equal(res.status, 0, res.stdout + res.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('khai không quyền vẫn bị chặn lúc chạy; permissions cũ chạy như trước (đủ action, entityMeta như cũ)', () => {
  assert.throws(() => E.defineEntity({ key: 'obr2api.khong', label: 'K', class: 'config', storage: { table: 'k' }, fields: { name: E.field.text('Tên') } }), /cần access|permissions/);
  const d = E.defineEntity({ key: 'obr2api.cu', label: 'Cũ', class: 'record', lifecycle: 'archive', storage: { table: 'k2' }, permissions: { read: 'documents:read', write: 'documents:write' }, fields: { name: E.field.text('Tên') } });
  assert.deepEqual(d.permissions, { read: 'documents:read', write: 'documents:write' });
  for (const k of ['create', 'update', 'archive', 'import']) assert.equal(d.actions[k].permission, 'documents:write', k);
  assert.equal(d.actions.get.permission, 'documents:read');
  const m = E.entityMeta(d, 'obr2api');
  assert.deepEqual(m.permissions, { read: 'documents:read', write: 'documents:write' });
  assert.equal('access' in m, false);
});
