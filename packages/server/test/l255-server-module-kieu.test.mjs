// [2026-12-27 01:04 PM Johnny Chu - Chu Hoàng Anh] L-255 — kiểm KIỂU: module dựng bằng @bizcity/module-sdk (ModuleDef) gán được cho ServerModule (createServer) và LifecycleModule
//   (installModules), kể cả khi khai nhiều thư mục migration. LANES 142 mở rộng migrations ở module-sdk + vòng đời nhưng bỏ sót ServerModule ⇒ open-cake vỡ kiểu ở
//   createServer / installModules; api-surface không bắt vì không so hai kiểu với nhau. Biên dịch qua = đạt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const rel = (dir, p) => path.relative(dir, path.join(here, p)).split(path.sep).join('/');

test('ModuleDef của module-sdk gán được cho ServerModule và LifecycleModule (một và nhiều thư mục migration) — tsc --strict', () => {
  const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  const dir = mkdtempSync(path.join(here, '.tmp-l255-'));
  try {
    writeFileSync(path.join(dir, 'kieu.ts'), `
import type { ModuleDef } from '${rel(dir, '../../module-sdk/dist/index.js')}';
import type { ServerModule, CreateServerOptions } from '${rel(dir, '../dist/index.js')}';
import type { LifecycleModule } from '${rel(dir, '../../platform/dist/core/module-lifecycle.js')}';
declare const m: ModuleDef;
export const s: ServerModule = m;
export const l: LifecycleModule = m;
export const opts: CreateServerOptions = { modules: [m] };
export const nhieu: ServerModule = { manifest: { key: 'a', version: '1.0.0' }, migrations: [new URL('file:///a/'), '/b'] };
// @ts-expect-error — migrations không nhận số: kiểu đi qua thật chứ không phải any
export const sai: ServerModule = { manifest: { key: 'a', version: '1.0.0' }, migrations: 1 };
`);
    writeFileSync(path.join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: 'NodeNext', moduleResolution: 'NodeNext', target: 'ES2022', skipLibCheck: true }, files: ['kieu.ts'] }));
    const r = spawnSync(process.execPath, [tsc, '-p', path.join(dir, 'tsconfig.json')], { encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
