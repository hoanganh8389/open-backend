// [2027-01-01 10:29 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-430 — dong-goi không ghi vào repo khi đóng gói: hai lượt cùng lúc (hai test AT-33, cổng, bộ ứng viên) đều tự kiểm ĐẠT.
//   Trước đây dong-goi viết lại packages/*/package.json (URL @bizcity/*, bỏ điều kiện development) rồi trả lại ở finally, và prepack của cli / server chép
//   templates/app, console/ vào thư mục gói rồi postpack xoá: lượt B đóng gói cli khi finally của lượt A đã trả lại "workspace:*" ⇒ tự kiểm KHÔNG ĐẠT.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const PKGS = readdirSync(path.join(REPO, 'packages')).filter((n) => existsSync(path.join(REPO, 'packages', n, 'package.json')));
const manifests = () => Object.fromEntries(PKGS.map((n) => [n, readFileSync(path.join(REPO, 'packages', n, 'package.json'), 'utf8')]));
// Bản chép prepack sinh ra trong thư mục gói (không theo dõi git): không được xuất hiện trong repo lúc đóng gói.
const BUNDLED = [path.join(REPO, 'packages', 'cli', 'templates', 'app'), path.join(REPO, 'packages', 'server', 'console')];

const packRun = (out) => new Promise((ok) => {
  const c = spawn(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, out, '--goc', `file:${out.split(path.sep).join('/')}/`], { cwd: REPO });
  let log = '';
  c.stdout.on('data', (d) => { log += d; });
  c.stderr.on('data', (d) => { log += d; });
  c.on('close', (code) => ok({ code, log }));
});

test('L-430 hai lượt dong-goi cùng lúc: cả hai tự kiểm ĐẠT, cùng tệp tgz; package.json của repo không đổi byte nào, không có bản chép prepack trong repo', { timeout: 900_000 }, async () => {
  const before = manifests();
  const pre = BUNDLED.filter((d) => existsSync(d));
  assert.deepEqual(pre, [], `thư mục chép prepack còn sót trong repo trước khi chạy: ${pre.join(', ')}`);
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l430-')));
  const seen = { changed: new Set(), bundled: new Set() };
  const poll = setInterval(() => {
    const now = manifests();
    for (const n of PKGS) if (now[n] !== before[n]) seen.changed.add(n);
    for (const d of BUNDLED) if (existsSync(d)) seen.bundled.add(path.relative(REPO, d));
  }, 25);
  const [a, b] = await Promise.all([packRun(path.join(tmp, 'a')), packRun(path.join(tmp, 'b'))]);
  clearInterval(poll);
  assert.equal(a.code, 0, 'lượt a: ' + a.log.slice(-1500));
  assert.equal(b.code, 0, 'lượt b: ' + b.log.slice(-1500));
  assert.deepEqual([...seen.changed], [], 'package.json trong repo bị ghi trong lúc đóng gói');
  assert.deepEqual([...seen.bundled], [], 'prepack chép vào thư mục gói trong repo');
  assert.deepEqual(manifests(), before);
  // Cùng commit, cùng nguồn ⇒ cùng tệp tgz (chỉ URL --goc khác nhau nằm trong package.json của gói, nên so tên tệp, không so sha).
  const tgz = (d) => readdirSync(d).filter((f) => f.endsWith('.tgz')).sort();
  assert.deepEqual(tgz(path.join(tmp, 'a')), tgz(path.join(tmp, 'b')));
});

// [2027-01-01 10:42 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-430 (OB-L0 duyệt) — prepack nhận thư mục đích qua DONG_GOI_TARGET (không nối vào chuỗi lệnh), kể cả prepack nhiều lệnh
test('L-430 prepack ghi vào DONG_GOI_TARGET, không vào thư mục gói trong repo — cả khi prepack là chuỗi nhiều lệnh', () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l430t-')));
  const r = spawnSync('node scripts/bundle-template.mjs copy && node scripts/bundle-template.mjs copy', { cwd: path.join(REPO, 'packages', 'cli'), shell: true, encoding: 'utf8', env: { ...process.env, DONG_GOI_TARGET: tmp } });
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.ok(existsSync(path.join(tmp, 'templates', 'app', 'package.json')), 'bản chép mẫu nằm trong thư mục đích');
  assert.equal(existsSync(BUNDLED[0]), false, 'không chép vào packages/cli/templates/app của repo');
});
