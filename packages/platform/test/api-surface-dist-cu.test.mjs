// [2026-12-27 10:06 AM Johnny Chu - Chu Hoàng Anh] LANES 956 / L-251 — api-surface --write không chụp từ dist cũ (ca LANES 953: dựng lại contracts, platform còn dist cũ).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/api-surface.mjs', import.meta.url));
const { staleDist } = await import(new URL('../../../tools/api-surface.mjs', import.meta.url).href);

function goi(root, ten, deps, srcGiay, distGiay) {
  const d = path.join(root, 'packages', ten);
  mkdirSync(path.join(d, 'src'), { recursive: true });
  mkdirSync(path.join(d, 'dist'), { recursive: true });
  writeFileSync(path.join(d, 'package.json'), JSON.stringify({ name: `@bizcity/${ten}`, version: '0.0.1', dependencies: Object.fromEntries(deps.map((x) => [`@bizcity/${x}`, 'workspace:*'])) }));
  const s = path.join(d, 'src', 'index.ts'); writeFileSync(s, 'export const a = 1;\n'); utimesSync(s, srcGiay, srcGiay);
  if (distGiay !== null) { const o = path.join(d, 'dist', 'index.d.ts'); writeFileSync(o, 'export declare const a = 1;\n'); utimesSync(o, distGiay, distGiay); }
}
function goc(t) {
  const r = mkdtempSync(path.join(tmpdir(), 'api-dist-cu-'));
  t.after(() => rmSync(r, { recursive: true, force: true }));
  return r;
}

test('L-251: dựng lại contracts nhưng platform còn dist cũ ⇒ platform bị báo (nguồn mới hơn: contracts)', (t) => {
  const r = goc(t);
  goi(r, 'contracts', [], 2000, 2100); // contracts: sửa 2000, dựng lại 2100
  goi(r, 'platform', ['contracts'], 1000, 1500); // platform: dựng 1500, trước khi contracts đổi
  assert.deepEqual(staleDist(r), [{ pkg: '@bizcity/platform', dir: 'platform', newerSource: '@bizcity/contracts' }]);
});

test('L-251: dựng đủ ⇒ không báo; chính gói sửa sau khi dựng ⇒ báo; gói không phụ thuộc thì không bị kéo', (t) => {
  const r = goc(t);
  goi(r, 'contracts', [], 2000, 2100);
  goi(r, 'platform', ['contracts'], 1000, 2200);
  goi(r, 'catalog', [], 500, 600); // không phụ thuộc contracts: dist cũ hơn contracts nhưng không sai
  assert.deepEqual(staleDist(r), []);
  utimesSync(path.join(r, 'packages', 'catalog', 'src', 'index.ts'), 700, 700);
  assert.deepEqual(staleDist(r).map((x) => x.pkg), ['@bizcity/catalog']);
});

test('L-251: gói chưa có dist không bị tính; --write gặp dist cũ ⇒ thoát 2, không ghi tệp chụp', (t) => {
  const r = goc(t);
  goi(r, 'contracts', [], 2000, null);
  assert.deepEqual(staleDist(r), []);
  goi(r, 'platform', ['contracts'], 1000, 1500);
  writeFileSync(path.join(r, 'packages', 'platform', 'package.json'), JSON.stringify({ name: '@bizcity/platform', version: '0.0.1', dependencies: { '@bizcity/contracts': 'workspace:*' } }));
  const file = path.join(r, 'snap.json');
  const p = spawnSync(process.execPath, [TOOL, '--write', '--root', r, '--file', file, '--consumer', `x=${r}@HEAD`], { encoding: 'utf8' });
  assert.equal(p.status, 2, p.stdout + p.stderr);
  assert.match(p.stderr, /API-3\.dist-cu ✗ @bizcity\/platform: dist dựng trước khi mã nguồn của @bizcity\/contracts đổi/);
  assert.equal(spawnSync(process.execPath, ['-e', `process.exit(require('fs').existsSync(${JSON.stringify(file)})?1:0)`]).status, 0, 'không được ghi tệp chụp');
});
