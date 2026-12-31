// [2026-12-31 11:34 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 — kiem-uif chấm bộ test CSDL: hết giờ là lỗi riêng có tên (không phải "test đỏ"), và mọi
//   lần FAIL đều để lại tệp bằng chứng (stdout, stderr, signal, error, thời gian chạy) ngoài cây repo. Không cần CSDL: bộ test giả viết vào thư mục tạm.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { runSuite } from '../../../tools/lib/db-suite.mjs';

const dir = mkdtempSync(path.join(tmpdir(), 'db-suite-'));
const fixture = (name, body) => { const f = path.join(dir, name); writeFileSync(f, `import { test, before } from 'node:test';\n${body}\n`); return f; };
const evidenceOf = (r) => { const m = r.findings.map((x) => /bằng chứng: (.+)$/.exec(x)?.[1]).find(Boolean); return m ? JSON.parse(readFileSync(m, 'utf8')) : null; };

test('hết giờ: một lỗi riêng nói rõ hết giờ sau bao lâu, không bị kể là test đỏ, và có tệp bằng chứng', () => {
  const file = fixture('slow.test.mjs', "test('nhanh', () => {});\ntest('chậm', async () => { console.log('dang-cho'); await new Promise((r) => setTimeout(r, 60000)); });");
  const r = runSuite({ id: 'X.slow', file, minTests: 2, what: 'giả', timeout: 3000, evidenceDir: dir });
  assert.equal(r.status, 'FAIL');
  assert.ok(r.findings.some((x) => /^hết giờ sau 3 s/.test(x)), `cần lỗi "hết giờ sau 3 s": ${r.findings.join(' | ')}`);
  assert.ok(!r.findings.some((x) => /^bộ test thoát|^assertion đỏ|^chỉ chạy/.test(x)), `hết giờ không được kể là test đỏ: ${r.findings.join(' | ')}`);
  const ev = evidenceOf(r);
  assert.ok(ev, 'cần tệp bằng chứng');
  assert.equal(ev.timedOut, true);
  assert.equal(ev.timeoutMs, 3000);
  assert.ok(ev.elapsedMs >= 3000, `elapsedMs ${ev.elapsedMs}`);
  assert.ok(String(ev.stdout).includes('dang-cho'), 'stdout của bộ test phải được giữ');
});

test('hook before ném lỗi: FAIL như cũ, và tệp bằng chứng giữ câu lỗi của hook', () => {
  const file = fixture('hook.test.mjs', "before(() => { throw new Error('ket-noi-csdl-hong'); });\ntest('a', () => {});\ntest('b', () => {});");
  const r = runSuite({ id: 'X.hook', file, minTests: 2, what: 'giả', timeout: 60000, evidenceDir: dir });
  assert.equal(r.status, 'FAIL');
  assert.ok(r.findings.some((x) => /^bộ test thoát 1/.test(x)), r.findings.join(' | '));
  const ev = evidenceOf(r);
  assert.ok(ev, 'cần tệp bằng chứng');
  assert.equal(ev.timedOut, false);
  assert.equal(ev.status, 1);
  assert.ok(`${ev.stdout}${ev.stderr}`.includes('ket-noi-csdl-hong'), 'câu lỗi của hook phải có trong bằng chứng');
});

test('đạt: không có tệp bằng chứng', () => {
  const file = fixture('ok.test.mjs', "test('a', () => {});\ntest('b', () => {});");
  const r = runSuite({ id: 'X.ok', file, minTests: 2, what: 'giả', timeout: 60000, evidenceDir: dir });
  assert.equal(r.status, 'PASS', r.summary);
  assert.ok(!r.findings.some((x) => /bằng chứng:/.test(x)));
});

test.after(() => { if (existsSync(dir)) rmSync(dir, { recursive: true, force: true }); });
