// [2026-12-28 10:04 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB09R2 — khối `bizcity:quickstart` của templates/tarball-app/README.md khớp lời in của `bizcity init`
//   (không CSDL): mọi dòng của khối là bước mà phép đo (scripts/measure-quickstart.mjs) biết chạy; mọi lệnh init in ra có trong khối, cùng thứ tự;
//   lệnh init trỏ CLI cùng phiên bản; các lệnh curl là đúng chuỗi gọi mà phép đo thực hiện. README lệch init ⇒ đỏ.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, CURLS, quickstartCommands } from '../scripts/measure-quickstart.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.join(HERE, '..', '..', '..');
const BIN = path.join(HERE, '..', 'bin', 'bizcity.mjs');
const VER = JSON.parse(readFileSync(path.join(HERE, '..', 'package.json'), 'utf8')).version;
const commands = quickstartCommands(readFileSync(path.join(REPO, 'templates', 'tarball-app', 'README.md'), 'utf8'));

test('khối quick start: mọi dòng là bước đo được; curl đúng chuỗi phép đo chạy; init trỏ CLI cùng phiên bản', () => {
  const kinds = commands.map(classify); // ném nếu README có dòng phép đo không chạy
  assert.deepEqual(kinds.filter((c) => c.kind === 'curl').map((c) => c.call), CURLS);
  const init = commands.find((l) => classify(l).step === 'init');
  assert.ok(init.includes(`/releases/download/v${VER}/bizcity-cli-${VER}.tgz`), `init dùng CLI ${VER}: ${init}`);
  // [2026-12-31 02:12 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER — DATABASE_URL chỉ cho lệnh init (không export): export thắng .env.run khi khởi động
  assert.equal(kinds[0].step, 'init', 'dòng đầu là init');
  assert.ok(kinds[0].env?.DATABASE_URL, 'DATABASE_URL đặt ngay trên lệnh init (init chép vào .env)');
  assert.ok(!kinds.some((c) => c.kind === 'export' && c.name === 'DATABASE_URL'), 'không export DATABASE_URL');
  for (const s of ['init', 'install', 'migrate', 'install-modules', 'bootstrap', 'start-ready', 'first-crud']) assert.ok(kinds.some((c) => c.step === s), `có bước ${s}`);
});

test('lệnh init in ra ⊆ khối README, cùng thứ tự', () => {
  const home = mkdtempSync(path.join(tmpdir(), 'ob09r2-readme-'));
  try {
    const dir = commands.find((l) => classify(l).kind === 'cd').slice(3);
    const env = { ...process.env, DATABASE_URL: 'postgres://u:p@127.0.0.1:5432/x' };
    const r = spawnSync(process.execPath, [BIN, 'init', dir, '--json'], { cwd: home, env, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const next = JSON.parse(r.stdout.trim().split('\n').pop()).data.next;
    assert.equal(next[0], `cd ${dir}`, 'init in lệnh cd đúng thư mục README dùng');
    const printed = next.filter((l) => !l.startsWith('cd ') && !l.startsWith('#'));
    const idx = printed.map((l) => commands.indexOf(l));
    assert.ok(idx.every((i) => i >= 0), `init in lệnh README không có: ${printed.filter((_, k) => idx[k] < 0).join(' | ')}`);
    assert.deepEqual(idx, [...idx].sort((a, b) => a - b), 'cùng thứ tự');
  } finally { rmSync(home, { recursive: true, force: true }); }
});
