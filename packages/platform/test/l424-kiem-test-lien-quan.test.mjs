// [2027-01-01 10:45 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — máy kiểm cổng kiem-test-lien-quan (mức báo): chạy đúng các tệp test liên quan tới thay đổi
//   (bizcity-test --select --shadow-since <gốc> --impact), in số chọn / hoãn / hỏng / thời gian; đề xuất chạy đủ thì không chạy trong cổng (SKIP, thoát 3).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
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
  put(d, '.gitignore', 'ran-*\n');
  // [2027-01-02 05:07 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 (cổng chỉ lập kế hoạch) — tệp test để lại dấu khi chạy: chứng minh có / không spawn test
  put(d, 'test/a.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { writeFileSync } from 'node:fs';\nimport { a } from '../src/a.mjs';\nwriteFileSync(new URL('../ran-a', import.meta.url), '1');\ntest('a', () => assert.equal(a, 1));\n");
  put(d, 'test/b.test.mjs', "import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { writeFileSync } from 'node:fs';\nimport { b } from '../src/b.mjs';\nwriteFileSync(new URL('../ran-b', import.meta.url), '1');\ntest('b', () => assert.equal(b, 2));\n");
  git(d, 'add', '-A'); git(d, 'commit', '-qm', 'base');
  return { d, base: git(d, 'rev-parse', 'HEAD') };
}
const run = (d, base, ...more) => spawnSync(process.execPath, [TOOL, '--repo', d, '--base', base, ...more], { encoding: 'utf8', timeout: 240_000 });

test('L-424 --chay chỉ chạy tệp liên quan: đổi src/a ⇒ chọn test/a, hoãn test/b, thoát 0, in số chọn / hoãn và thời gian', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'src/a.mjs', 'export const a = 1; // đổi\n');
  git(d, 'commit', '-qam', 'change a');
  const r = run(d, base, '--chay');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /chọn 1 · hoãn 1/);
  assert.match(r.stdout, /test\/a\.test\.mjs/);
  assert.match(r.stdout, /thời gian/);
});

test('L-424 --chay: tệp được chọn hỏng ⇒ thoát 1 và nêu tệp', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'src/a.mjs', 'export const a = 3;\n');
  git(d, 'commit', '-qam', 'break a');
  const r = run(d, base, '--chay');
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

// [2027-01-01 10:54 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 (OB-L0 chốt (b)) — cổng: mục test liên quan thoát 3 (đề xuất chạy đủ) vào ô báo với nhãn "chưa chạy", KHÔNG phải SKIP
//   (SKIP 0 vẫn là luật merge) và không phải ĐẠT; thoát 1 vào ô báo kèm tên tệp hỏng.
const GATE = path.join(REPO, 'tools', 'kiem-truoc-merge.mjs');
function gateWith(code, text) {
  const d = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l424g-')));
  writeFileSync(path.join(d, 'may.mjs'), `console.log(${JSON.stringify(text)}); process.exit(${code});\n`);
  writeFileSync(path.join(d, 'ds.json'), JSON.stringify([{ ten: 'kiem-test-lien-quan', tep: 'may.mjs', nhom: 'sau', canCsdl: true, muc: 'bao', chuaChay: 3, inKhiBao: true }]));
  return spawnSync(process.execPath, [GATE, '--danh-sach', path.join(d, 'ds.json')], { encoding: 'utf8', env: { ...process.env, TEST_DATABASE_URL: 'postgres://gia' } });
}

test('L-424 cổng: thoát 3 ⇒ ô báo, nhãn "chưa chạy" nêu số tệp và nơi chạy đủ; SKIP 0, không ĐẠT', () => {
  const r = gateWith(3, 'kiem-test-lien-quan: chưa chạy: thay đổi toàn cục, cần bộ đầy đủ (664 tệp) — chạy ở kiem-ban-phat-hanh qua biên nhận G19');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /kiem-test-lien-quan\s+CHƯA CHẠY \(báo, không chặn\)/);
  assert.match(r.stdout, /cần bộ đầy đủ \(664 tệp\) — chạy ở kiem-ban-phat-hanh qua biên nhận G19/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 0 · PASS 0 · báo hỏng 1 — ĐẠT/);
});

test('L-424 cổng: thoát 1 ⇒ ô báo, in tên tệp hỏng; không chặn', () => {
  const r = gateWith(1, '  hỏng packages/x/test/a.test.mjs\nkiem-test-lien-quan: chọn 3 · hoãn 9 · hỏng 1 · thời gian 12 s — KHÔNG ĐẠT');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stdout, /KHÔNG ĐẠT \(báo, không chặn\)/);
  assert.match(r.stdout, /hỏng packages\/x\/test\/a\.test\.mjs/);
  assert.match(r.stdout, /FAIL chặn 0 · SKIP 0 · PASS 0 · báo hỏng 1 — ĐẠT/);
});

test('L-424 công cụ: đề xuất chạy đủ ⇒ dòng cuối là nhãn "chưa chạy" có số tệp', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'package.json', JSON.stringify({ name: 'fx', private: true, type: 'module', version: '2.0.0' }) + '\n');
  git(d, 'commit', '-qam', 'pkg');
  const r = run(d, base);
  assert.equal(r.status, 3);
  assert.match(r.stdout.trim().split(/\r?\n/).pop(), /^kiem-test-lien-quan: chưa chạy: thay đổi toàn cục, cần bộ đầy đủ \(2 tệp\) — chạy ở kiem-ban-phat-hanh qua biên nhận G19$/);
});

// [2027-01-02 05:07 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 (OB-L0 2027-01-02) — cổng chỉ lập kế hoạch: mục trong cổng đã chạy 303 tệp (4736 s) cho một PR nhỏ (#1430).
//   Mặc định công cụ in kế hoạch, không spawn test nào, thoát 3 (cổng: CHƯA CHẠY ở ô báo); chạy thật cần --chay, cổng không bao giờ truyền.
test('L-424 mặc định chỉ lập kế hoạch: in chọn / hoãn và tên tệp, không chạy tệp test nào, thoát 3 với nhãn "chưa chạy: chỉ lập kế hoạch"', { timeout: 300_000 }, () => {
  const { d, base } = fixture();
  put(d, 'src/a.mjs', 'export const a = 1; // đổi\n');
  git(d, 'commit', '-qam', 'change a');
  const r = run(d, base);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.match(r.stdout, /chọn 1 · hoãn 1/);
  assert.match(r.stdout, /test\/a\.test\.mjs/);
  assert.match(r.stdout.trim().split(/\r?\n/).pop(), /^kiem-test-lien-quan: chưa chạy: chỉ lập kế hoạch \(chọn 1 · hoãn 1 \/ 2 tệp\) — cổng không chạy test cho tới khi bộ chọn hẹp lại \(L-424\)$/);
  assert.equal(existsSync(path.join(d, 'ran-a')) || existsSync(path.join(d, 'ran-b')), false, 'một tệp test đã chạy');
});

test('L-424 mục cổng không truyền --chay, không cần CSDL thử (chỉ lập kế hoạch)', async () => {
  const { DANH_SACH } = await import(new URL('../../../tools/kiem-truoc-merge.mjs', import.meta.url).href);
  const m = DANH_SACH.find((x) => x.ten === 'kiem-test-lien-quan');
  assert.ok(m, 'mục kiem-test-lien-quan có trong cổng');
  assert.equal((m.doi ?? []).includes('--chay'), false);
  assert.equal(Boolean(m.canCsdl), false);
  assert.equal(m.chuaChay, 3);
});
