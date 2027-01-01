// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 05:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — @bizcity/server/org-units: cây đơn vị của catalog qua mặt tiền server (app chỉ import server + module-sdk).
//   orgUnits() trả action catalog.org-unit.* (thêm vào createServer({ actions })) và nguồn migration của phần organization; lắp cổng MASTERDATA + kiểm phạm vi gán vai.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const pkg = JSON.parse(readFileSync(path.join(HERE, '..', 'package.json'), 'utf8'));

test('package.json: subpath ./org-units được xuất, phụ thuộc @bizcity/catalog; index của server không đổi', () => {
  assert.deepEqual(pkg.exports['./org-units'], { types: './dist/org-units.d.ts', import: './dist/org-units.js' });
  assert.equal(pkg.dependencies['@bizcity/catalog'], 'workspace:*');
});

test('orgUnits(): action catalog.org-unit.* + migration của phần organization; lắp MASTERDATA; mã bản cài thiếu ⇒ lỗi nói rõ', async () => {
  const { orgUnits } = await import('../dist/org-units.js');
  const { hasPort } = await import('@bizcity/platform/core/ports');
  const { MASTERDATA } = await import('@bizcity/platform/core/masterdata-port');
  const u = orgUnits({ instance: 'ou-thu' });
  const ids = u.actions.map((a) => a.id);
  for (const id of ['catalog.org-unit.create', 'catalog.org-unit.update', 'catalog.org-unit.list', 'catalog.org-unit.get']) assert.ok(ids.includes(id), `${id} có trong actions`);
  assert.ok(!ids.some((id) => id.startsWith('catalog.warehouse.')), 'không chọn kho ⇒ không có action kho');
  assert.ok(u.migrations.length >= 1 && u.migrations.every((m) => typeof m.name === 'string' && existsSync(m.dir)), 'mọi nguồn migration có thư mục thật');
  assert.ok(u.migrations.some((m) => m.name === 'catalog-organization'), JSON.stringify(u.migrations.map((m) => m.name)));
  assert.equal(hasPort(MASTERDATA), true, 'cổng MASTERDATA đã lắp');
  assert.ok(orgUnits({ instance: 'ou-thu', warehouses: true }).actions.some((a) => a.id === 'catalog.warehouse.create'), 'warehouses: true ⇒ có kho');
  const keep = process.env.BIZCITY_INSTANCE; delete process.env.BIZCITY_INSTANCE;
  try { assert.throws(() => orgUnits({ instance: ' ' }), /mã bản cài/); } finally { if (keep !== undefined) process.env.BIZCITY_INSTANCE = keep; }
});
