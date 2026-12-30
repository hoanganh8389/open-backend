// [2026-12-29 11:07 AM Johnny Chu - Chu Hoàng Anh] OB-L2-LEAN01 — LEAN-01 "cài mới và chạy từ một artifact đã ghim, không cần checkout lõi": phần AT-01 / AT-33 chưa khẳng định.
//   AT-01 chạy app ngoài repo từ tarball đóng từ nguồn (không liên kết workspace, chỉ import server + module-sdk); AT-33 cài từ GitHub Release
//   đã đăng (đối chiếu SHA256SUMS) rồi chạy production. Tệp này khoá điều còn lại: mẫu app KHAI phụ thuộc đã ghim — lõi trỏ tệp .tgz của
//   MỘT bản phát hành (URL Release bất biến), thư viện dùng chung đúng một phiên bản (không ^ ~ * latest), không file: / link: / workspace:,
//   và pnpm-workspace.yaml của mẫu chỉ là chính app (không leo về repo lõi).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const RELEASE = /^https:\/\/github\.com\/hoanganh8389\/open-(?:silk|backend)\/releases\/download\/v([0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?)\/bizcity-([a-z-]+)-\1\.tgz$/;
const EXACT = /^[0-9]+\.[0-9]+\.[0-9]+(?:-[0-9A-Za-z.]+)?$/;

/** Lỗi ghim của một package.json (rỗng = đạt). */
export function pinProblems(pj) {
  const out = []; const versions = new Set();
  for (const [field, deps] of Object.entries({ dependencies: pj.dependencies ?? {}, devDependencies: pj.devDependencies ?? {} })) {
    for (const [name, spec] of Object.entries(deps)) {
      if (/^(file|link|workspace|portal):/.test(spec)) { out.push(`${field}.${name}: ${spec} trỏ về máy / workspace`); continue; }
      if (name.startsWith('@bizcity/')) {
        const m = RELEASE.exec(spec);
        if (!m) { out.push(`${field}.${name}: không phải tệp .tgz của một bản Release (${spec})`); continue; }
        if (`@bizcity/${m[2]}` !== name) out.push(`${field}.${name}: URL là gói ${m[2]}`);
        versions.add(m[1]);
      } else if (!EXACT.test(spec)) out.push(`${field}.${name}: ${spec} không ghim đúng một phiên bản`);
    }
  }
  if (versions.size > 1) out.push(`gói lõi trộn nhiều bản: ${[...versions].sort().join(', ')}`);
  if (versions.size === 0) out.push('không khai gói lõi nào');
  return out;
}

test('LEAN-01 mẫu app khai lõi từ MỘT bản Release đã ghim, thư viện đúng một phiên bản, không trỏ workspace', () => {
  const pj = JSON.parse(readFileSync(path.join(TPL, 'package.json'), 'utf8'));
  assert.deepEqual(pinProblems(pj), []);
  const ws = readFileSync(path.join(TPL, 'pnpm-workspace.yaml'), 'utf8');
  assert.deepEqual([...ws.matchAll(/^\s*-\s*["']?([^"'\s]+)["']?\s*$/gm)].map((m) => m[1]), ['.'], 'workspace của app chỉ là chính app');
});

test('LEAN-01 kiểm ghim bắt được: dải phiên bản, file:, workspace:, URL nhánh, trộn bản', () => {
  const ok = { dependencies: { '@bizcity/server': 'https://github.com/hoanganh8389/open-backend/releases/download/v1.2.3/bizcity-server-1.2.3.tgz', pg: '8.13.1' } };
  assert.deepEqual(pinProblems(ok), []);
  const bad = (deps) => pinProblems({ dependencies: { ...ok.dependencies, ...deps } });
  assert.match(bad({ pg: '^8.13.1' }).join(), /không ghim/);
  assert.match(bad({ zod: 'latest' }).join(), /không ghim/);
  assert.match(bad({ '@bizcity/server': 'file:../../packages/server' }).join(), /workspace/);
  assert.match(bad({ '@bizcity/module-sdk': 'workspace:*' }).join(), /workspace/);
  assert.match(bad({ '@bizcity/server': 'github:hoanganh8389/open-backend#main' }).join(), /Release/);
  assert.match(bad({ '@bizcity/module-sdk': 'https://github.com/hoanganh8389/open-backend/releases/download/v1.2.4/bizcity-module-sdk-1.2.4.tgz' }).join(), /trộn nhiều bản/);
  assert.match(bad({ '@bizcity/module-sdk': 'https://github.com/hoanganh8389/open-backend/releases/download/v1.2.3/bizcity-server-1.2.3.tgz' }).join(), /URL là gói server/);
});
