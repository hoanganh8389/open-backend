// [2027-01-01 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — máy kiểm cổng kiem-test-lien-quan (mức báo): chạy đúng các tệp test liên quan tới thay đổi
//   (bizcity-test --select --shadow-since <gốc> --impact), in số chọn / hoãn / hỏng / thời gian; đề xuất chạy đủ thì không chạy trong cổng (SKIP, thoát 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const TOOL = path.join(REPO, 'tools', 'kiem-test-lien-quan.mjs');
const git = (cwd, ...a) => { const r = spawnSync('git', a, { cwd, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return r.stdout.trim(); };
const put = (dir, rel, text) => { mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true }); writeFileSync(path.join(dir, rel), text); };

/** Repo nhỏ: hai mã nguồn, mỗi cái một tệp test; trả thư mục và sha commit gốc. */
function fixture() {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l424-')));
  git(d, 'init', '-q', '-b', 'main');
  git(d, 'config', 'user.email', 't@example.invalid'); git(d, 'config', 'user.name', 't');
  put(d, 'package.json', JSON.stringify({ name: 'fx', private: true, type: 'module' }) + '\n');
  put(d, 'bizcity.test.json', JSON.stringify({ repo: 'fx', runner: 'node-test', roots: ['test'], suffix: ['.test.mjs'] }) + '\n');
  put(d, 'src/a.mjs', 'export const a = 1;\n');
  put(d, 'src/b.mjs', 'export const b = 2;\n');
  put(d, 'test/a.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { a } from '../src/a.mjs';\ntest('a', () => assert.equal(a, 1));\n");
  put(d, 'test/b.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { b } from '../src/b.mjs';\ntest('b', () => assert.equal(b, 2));\n");
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'base');
  return { d, base: git(d, 'rev-parse', 'HEAD') };
}
const run = (d, base) => spawnSync(process.execPath, [TOOL, '--repo', d, '--base', base], { encoding: 'utf8', timeout: 240_000 });

test('L-424 chỉ chạy tệp liên quan: đổi src/a ⇒ chọn test/a, hoãn test/b, thoát 0, in số chọn / hoãn và thời gian', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'src/a.mjs', 'export const a = 1; // đổi\n');
  git(d, 'commit', '-qam', 'change a');
  const r = run(d, base);
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /chọn 1 · hoãn 1/);
  assert.match(r.stdout, /test\/a\.test\.mjs/);
  assert.match(r.stdout, /thời gian/);
});

test('L-424 tệp được chọn hỏng ⇒ thoát 1 và nêu tệp', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'src/a.mjs', 'export const a = 3;\n');
  git(d, 'commit', '-qam', 'break a');
  const r = run(d, base);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /hỏng 1/);
  assert.match(r.stdout, /test\/a\.test\.mjs/);
});

test('L-424 đề xuất chạy đủ (đổi package.json) ⇒ không chạy trong cổng, thoát 3 (SKIP, không phải ĐẠT), nêu lý do', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'package.json', JSON.stringify({ name: 'fx', private: true, type: 'module', version: '1.0.0' }) + '\n');
  git(d, 'commit', '-qam', 'pkg');
  const r = run(d, base);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stdout, /chạy đủ/);
  assert.doesNotMatch(r.stdout, /chọn \d+ · hoãn/);
});

test('L-424 thiếu gốc so sánh ⇒ thoát 2', () => {
  const r = spawnSync(process.execPath, [TOOL, '--repo', REPO], { encoding: 'utf8' });
  assert.equal(r.status, 2, r.stdout + r.stderr);
});
