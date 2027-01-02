// [2027-01-02 07:22 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-429 (OB-L0 giao) — kiem-test-lien-quan báo "hỏng 14" cho #1430 (754f0eb3): mọi dòng vấn đề của bizcity-test
//   trừ FILES_DEFERRED bị gộp thành "hỏng", nên một tệp BỎ QUA (SKIP_NOT_ALLOWED, ví dụ thiếu TEST_PG_CONTAINER) in y như một tệp ĐỎ; mã vấn đề bị bỏ; thư mục lượt chạy
//   bị xoá nên 8 / 14 tên tệp mất hẳn; bizcity-test chỉ in 20 vấn đề đầu, không nói đã cắt. Sau sửa: mỗi tệp một dòng FAIL / SKIP / LỖI kèm mã, dòng tổng tách từng loại,
//   thư mục lượt chạy được giữ (in đường dẫn) khi không xanh, danh sách đọc từ aggregate.json (đủ, không bị cắt) và bizcity-test ghi rõ khi cắt.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TOOL = path.join(REPO, 'tools', 'kiem-test-lien-quan.mjs');
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const put = (dir, rel, text) => { mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); writeFileSync(path.join(dir, rel), text); };
const T = (body) => `import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { a } from '../src/a.mjs';\n${body}\n`;

/** Repo nhỏ: src/a.mjs và các tệp test (tên → thân) cùng import a; trả thư mục và commit gốc. */
function fixture(tests) {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l429-')));
  git(d, 'init', '-q', '-b', 'main');
  git(d, 'config', 'user.email', 't@example.invalid'); git(d, 'config', 'user.name', 't');
  put(d, 'package.json', JSON.stringify({ name: 'fx', private: true, type: 'module' }) + '\n');
  put(d, 'bizcity.test.json', JSON.stringify({ repo: 'fx', runner: 'node-test', roots: ['test'], suffix: ['.test.mjs'] }) + '\n');
  put(d, 'src/a.mjs', 'export const a = 1;\n');
  for (const [name, body] of Object.entries(tests)) put(d, `test/${name}.test.mjs`, T(body));
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'base');
  const base = git(d, 'rev-parse', 'HEAD');
  put(d, 'src/a.mjs', 'export const a = 1; // đổi\n'); git(d, 'commit', '-qam', 'change a');
  return { d, base };
}
const run = (d, base) => spawnSync(process.execPath, [TOOL, '--repo', d, '--base', base, '--chay'], { encoding: 'utf8', timeout: 240_000 });
const kept = (out) => { const m = /giữ bằng chứng lượt chạy: (.+)$/m.exec(out); return m ? m[1].trim() : null; };

test('L-429 tệp BỎ QUA và tệp ĐỎ được tách: mỗi tệp một dòng kèm mã, dòng tổng đếm FAIL / SKIP riêng', { timeout: 300_000 }, () => {
  const { d, base } = fixture({ hong: "test('x', () => assert.equal(a, 2));", boqua: "test('x', { skip: 'không có container' }, () => {});" });
  const r = run(d, base);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^ {2}FAIL test\/hong\.test\.mjs — FILE_FAILED: /m);
  assert.match(r.stdout, /^ {2}SKIP test\/boqua\.test\.mjs — SKIP_NOT_ALLOWED: /m);
  assert.doesNotMatch(r.stdout, /FAIL test\/boqua/, 'a skipped file is never printed as a failure');
  assert.match(r.stdout, /hỏng 2 \(FAIL 1 · SKIP 1 · LỖI 0\)/);
  assert.doesNotMatch(r.stdout, /LỖI \(batch/, 'a failed batch is not listed again when its files are');
  const k = kept(r.stdout); if (k) rmSync(k, { recursive: true, force: true });
});

test('L-429 không xanh ⇒ thư mục lượt chạy được giữ và in đường dẫn; xanh ⇒ không giữ', { timeout: 300_000 }, () => {
  const bad = fixture({ boqua: "test('x', { skip: 'không có container' }, () => {});" });
  const r = run(bad.d, bad.base);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const k = kept(r.stdout);
  assert.ok(k && existsSync(k), `the run folder is kept and named: ${r.stdout}`);
  rmSync(k, { recursive: true, force: true });
  const ok = fixture({ tot: "test('x', () => assert.equal(a, 1));" });
  const g = run(ok.d, ok.base);
  assert.equal(g.status, 0, g.stdout + g.stderr);
  assert.equal(kept(g.stdout), null);
});

test('L-429 hơn 20 tệp hỏng ⇒ liệt kê đủ (đọc aggregate.json), không cắt ở 20', { timeout: 300_000 }, () => {
  const tests = {}; for (let i = 0; i < 23; i++) tests[`h${String(i).padStart(2, '0')}`] = "test('x', () => assert.equal(a, 2));";
  const { d, base } = fixture(tests);
  const r = run(d, base);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal((r.stdout.match(/^ {2}FAIL test\/h\d\d\.test\.mjs/gm) ?? []).length, 23, r.stdout);
  assert.match(r.stdout, /hỏng 23 \(FAIL 23 · SKIP 0 · LỖI 0\)/);
  const k = kept(r.stdout); if (k) rmSync(k, { recursive: true, force: true });
});

test('L-429 bizcity-test ghi rõ khi cắt danh sách vấn đề ở 20', { timeout: 300_000 }, () => {
  const tests = {}; for (let i = 0; i < 22; i++) tests[`h${String(i).padStart(2, '0')}`] = "test('x', () => assert.equal(a, 2));";
  const { d } = fixture(tests);
  const root = mkdtempSync(path.join(tmpdir(), 'oc-l429r-'));
  const r = spawnSync(process.execPath, [path.join(REPO, 'packages/testing/bin/bizcity-test.mjs'), 'run', '--root', root], { cwd: d, encoding: 'utf8', timeout: 240_000 });
  rmSync(root, { recursive: true, force: true });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  const cut = /… (\d+) more problem\(s\) not shown/.exec(r.stdout);
  assert.ok(cut && Number(cut[1]) >= 2, 'the cut is named with the count left out');
  assert.equal((r.stdout.match(/^ {2}[A-Z_]+ (test\/|batch )/gm) ?? []).length, 20, 'still 20 lines, then the note');
});
