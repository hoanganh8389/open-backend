// [2026-12-30 10:14 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G19 / G24 — tools/candidate-receipt.mjs: a planted failing test ⇒ G19 FAIL; a hang is killed at the
//   per-file limit and recorded as a timeout while the run goes on (L-302); a receipt for another commit ⇒ NOT_RUN (stale); a dirty checkout is refused;
//   a skip without a reason or a partial run is never PASS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TOOL = fileURLToPath(new URL('../../../tools/candidate-receipt.mjs', import.meta.url));
const C = await import(new URL('../../../tools/candidate-receipt.mjs', import.meta.url).href);
const SHA = 'a'.repeat(40); const OTHER = 'b'.repeat(40);
const row = (o = {}) => ({ file: 'x.test.mjs', status: 'pass', ms: 1, tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0, skips: [], failures: [], ...o });
const rec = (o = {}) => ({ schema: C.SCHEMA, commit: SHA, clean: true, partial: false, build: { ok: true }, gate: { ok: true, line: 'FAIL chặn 0' }, suite: { files: [row()] }, ...o });

test('candidateStatus: PASS only for a full clean run on the candidate; stale / partial / no reason never PASS', () => {
  assert.equal(C.candidateStatus(rec(), SHA).status, 'PASS');
  assert.equal(C.candidateStatus(rec(), undefined).status, 'NOT_RUN');
  assert.equal(C.candidateStatus(null, SHA).status, 'NOT_RUN');
  const stale = C.candidateStatus(rec(), OTHER);
  assert.equal(stale.status, 'NOT_RUN'); assert.match(stale.why, /stale/);
  assert.equal(C.candidateFresh(rec(), SHA), true); assert.equal(C.candidateFresh(rec(), OTHER), false); assert.equal(C.candidateFresh(rec({ commit: 'abc' }), 'abc'), false);
  assert.equal(C.candidateStatus(rec({ suite: { files: [row(), row({ status: 'fail', fail: 1 })] } }), SHA).status, 'FAIL');
  assert.equal(C.candidateStatus(rec({ suite: { files: [row({ status: 'timeout' })] } }), SHA).status, 'FAIL');
  assert.equal(C.candidateStatus(rec({ gate: { ok: false, line: 'FAIL chặn 1' } }), SHA).status, 'FAIL');
  assert.equal(C.candidateStatus(rec({ build: { ok: false } }), SHA).status, 'FAIL');
  assert.equal(C.candidateStatus(rec({ partial: true }), SHA).status, 'NOT_RUN');
  assert.equal(C.candidateStatus(rec({ gate: { ok: null } }), SHA).status, 'NOT_RUN');
  assert.equal(C.candidateStatus(rec({ clean: false }), SHA).status, 'NOT_RUN');
  assert.equal(C.candidateStatus(rec({ suite: { files: [row({ skipped: 1, skips: [{ name: 't', reason: '' }] })] } }), SHA).status, 'NOT_RUN');
  const ok = C.candidateStatus(rec({ suite: { files: [row({ skipped: 1, skips: [{ name: 't', reason: 'không có TEST_DATABASE_URL' }] })] } }), SHA);
  assert.equal(ok.status, 'PASS'); assert.match(ok.why, /1 skip\(s\) listed with reasons/);
});

test('the full suite is the test:chuoi globs', () => {
  const root = fileURLToPath(new URL('../../..', import.meta.url));
  const chuoi = JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).scripts['test:chuoi'];
  for (const d of C.SUITE) assert.ok(chuoi.includes(`"${d}/*.test.mjs"`), `${d} is in test:chuoi`);
  assert.equal((chuoi.match(/\*\.test\.mjs/g) ?? []).length, C.SUITE.length, 'no glob of test:chuoi is missing');
  const files = C.suiteFiles(root);
  assert.ok(files.includes('packages/platform/test/candidate-receipt.test.mjs') && files.some((f) => f.startsWith('templates/')), 'expands */ dirs');
});

test('red: planted failing test ⇒ G19 FAIL; a hang is killed and recorded, the run goes on; another commit ⇒ NOT_RUN; dirty checkout refused', { timeout: 120_000 }, () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'cand-rcpt-'));
  try {
    const g = (...a) => execFileSync('git', ['-C', dir, ...a], { encoding: 'utf8' }).trim();
    g('init', '-q'); g('config', 'user.email', 't@t'); g('config', 'user.name', 't');
    mkdirSync(path.join(dir, 't'));
    writeFileSync(path.join(dir, 't/ok.test.mjs'), "import { test } from 'node:test'; test('ok', () => {}); test('db', { skip: 'không có TEST_DATABASE_URL' }, () => {});\n");
    writeFileSync(path.join(dir, 't/bad.test.mjs'), "import { test } from 'node:test'; import assert from 'node:assert'; test('planted', () => assert.equal(1, 2));\n");
    writeFileSync(path.join(dir, 't/hang.test.mjs'), "import { test } from 'node:test'; test('hang', () => { for (;;) {} });\n");
    writeFileSync(path.join(dir, 't/after.test.mjs'), "import { test } from 'node:test'; test('after the hang', () => {});\n");
    g('add', '.'); g('commit', '-qm', 'c');
    const head = g('rev-parse', 'HEAD');
    const out = path.join(dir, 'r.json');
    const run = (files) => spawnSync(process.execPath, [TOOL, '--root', dir, '--commit', head, '--files', files, '--skip-build', '--skip-gate', '--file-timeout', '6', '--test-timeout', '3', '--out', out], { encoding: 'utf8' });
    const r = run('t/ok.test.mjs,t/bad.test.mjs,t/hang.test.mjs,t/after.test.mjs');
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const R = JSON.parse(readFileSync(out, 'utf8'));
    const by = Object.fromEntries(R.suite.files.map((f) => [f.file, f]));
    assert.equal(R.commit, head);
    assert.equal(by['t/ok.test.mjs'].status, 'pass'); assert.deepEqual(by['t/ok.test.mjs'].skips, [{ name: 'db', reason: 'không có TEST_DATABASE_URL' }]);
    assert.equal(by['t/bad.test.mjs'].status, 'fail'); assert.deepEqual(by['t/bad.test.mjs'].failures, ['planted']);
    assert.equal(by['t/hang.test.mjs'].status, 'timeout'); assert.ok(by['t/hang.test.mjs'].ms < 20_000);
    assert.equal(by['t/after.test.mjs'].status, 'pass', 'the run continues after a hang');
    assert.equal(C.candidateStatus(R, head).status, 'FAIL');
    assert.equal(C.candidateStatus(R, OTHER).status, 'NOT_RUN', 'stale commit');
    // a passing partial run is still not PASS
    assert.equal(run('t/ok.test.mjs').status, 0);
    assert.equal(C.candidateStatus(JSON.parse(readFileSync(out, 'utf8')), head).status, 'NOT_RUN');
    writeFileSync(path.join(dir, 't/ok.test.mjs'), '// changed\n');
    const d = run('t/ok.test.mjs');
    assert.equal(d.status, 2); assert.match(d.stderr, /tracked changes/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
