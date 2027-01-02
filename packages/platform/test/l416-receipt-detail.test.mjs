// [2027-01-01 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-416 — the G19 receipt keeps enough to diagnose a FAIL without a rerun: every gate check with its
//   status and reason, the first error message of each failing test, and missing test setup recorded as a FAIL (not 37 silent skips).
//   candidate-suite@1 stays backward compatible: new fields only (gate.checks, files[].failureDetails, setup).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const C = await import(new URL('../../../tools/candidate-receipt.mjs', import.meta.url).href);
const SHA = 'a'.repeat(40);
const row = (o = {}) => ({ file: 'x.test.mjs', status: 'pass', ms: 1, tests: 2, pass: 2, fail: 0, cancelled: 0, skipped: 0, todo: 0, skips: [], failures: [], ...o });
const rec = (o = {}) => ({ schema: C.SCHEMA, commit: SHA, clean: true, partial: false, build: { ok: true }, gate: { ok: true, line: 'FAIL chặn 0' }, suite: { files: [row()] }, ...o });

test('parseGate: every check line with its status, time, reason, and the tail printed under a blocking failure', () => {
  const out = [
    '✓ dist: 7 gói của chuỗi build có dist mới hơn nguồn',
    `✓ ${'kiem-dau'.padEnd(32)} ĐẠT · 1312 ms`,
    `· ${'kiem-console-csdl'.padEnd(32)} SKIP · không có TEST_DATABASE_URL — chưa chạy test CSDL · chạy trên Postgres thử`,
    `✗ ${'kiem-lien-ket'.padEnd(32)} KHÔNG ĐẠT · 4463 ms · thoát 1`,
    '    docs/a.md:3 → b.md không có',
    '    1 liên kết hỏng',
    `! ${'kiem-lean-code --check'.padEnd(32)} KHÔNG ĐẠT (báo, không chặn) · 157396 ms · thoát 1 · mức báo: nợ cũ toàn repo`,
    '✗ dist  packages/server/dist mất trong lúc chạy',
    'kiem-truoc-merge (tat-ca): FAIL chặn 2 · SKIP 1 · PASS 1 · báo hỏng 1 — KHÔNG ĐẠT',
  ].join('\n');
  const g = C.parseGate(out);
  const by = Object.fromEntries(g.map((x) => [x.name, x]));
  assert.deepEqual(by['kiem-dau'], { name: 'kiem-dau', status: 'pass', ms: 1312 });
  assert.equal(by['kiem-console-csdl'].status, 'skip');
  assert.match(by['kiem-console-csdl'].reason, /TEST_DATABASE_URL/);
  assert.equal(by['kiem-lien-ket'].status, 'fail');
  assert.equal(by['kiem-lien-ket'].reason, 'thoát 1');
  assert.deepEqual(by['kiem-lien-ket'].tail, ['docs/a.md:3 → b.md không có', '1 liên kết hỏng']);
  assert.equal(by['kiem-lean-code --check'].status, 'warn');
  assert.equal(by.dist.status, 'fail');
  assert.match(by.dist.reason, /mất trong lúc chạy/);
  assert.equal(g.filter((x) => x.name === 'dist').length, 1, 'the "✓ dist: …" freshness line is not a check row');
});

test('parseTap: each failing test keeps its first error message (single-quoted and block form); failures stays a list of names', () => {
  const tap = [
    'TAP version 13',
    '# Subtest: adds',
    'not ok 1 - adds',
    '  ---',
    '  duration_ms: 3.1',
    "  failureType: 'testCodeFailure'",
    "  error: 'Expected values to be strictly equal:\\n\\n1 !== 2\\n'",
    "  code: 'ERR_ASSERTION'",
    '  ...',
    '# Subtest: connects',
    'not ok 2 - connects',
    '  ---',
    '  duration_ms: 9',
    '  error: |-',
    '    permission denied to create role',
    '    at Object.query',
    '  code: 42501',
    '  ...',
    'ok 3 - fine',
    '# tests 3', '# pass 1', '# fail 2',
  ].join('\n');
  const t = C.parseTap(tap);
  assert.deepEqual(t.failures, ['adds', 'connects']);
  assert.equal(t.failureDetails.length, 2);
  assert.match(t.failureDetails[0].error, /1 !== 2/);
  assert.equal(t.failureDetails[0].name, 'adds');
  assert.match(t.failureDetails[1].error, /^permission denied to create role/);
  assert.ok(t.failureDetails.every((d) => d.error.length <= 400));
});

test('setupCheck: the setup the suite needs is named when missing; all present ⇒ ok', () => {
  const root = mkdtempSync(path.join(tmpdir(), 'l416-'));
  try {
    mkdirSync(path.join(root, 'templates/workspace-app/test'), { recursive: true });
    writeFileSync(path.join(root, 'templates/workspace-app/package.json'), '{}');
    const none = C.setupCheck({ root, env: {}, pgDump: () => false });
    assert.equal(none.ok, false);
    const text = none.missing.join(' | ');
    for (const k of ['TEST_DATABASE_URL', 'TEST_PG_CONTAINER', 'LEAN04_APP_DIRS', 'templates/workspace-app']) assert.match(text, new RegExp(k.replace('/', '\\/')), k);
    const noDump = C.setupCheck({ root, env: { TEST_DATABASE_URL: 'x', TEST_PG_CONTAINER: 'pg', LEAN04_APP_DIRS: 'a' }, pgDump: () => false });
    assert.match(noDump.missing.join(' '), /pg_dump/);
    mkdirSync(path.join(root, 'templates/workspace-app/node_modules/@bizcity/testing'), { recursive: true });
    const all = C.setupCheck({ root, env: { TEST_DATABASE_URL: 'x', TEST_PG_CONTAINER: 'pg', LEAN04_APP_DIRS: 'a' }, pgDump: (c) => c === 'pg' });
    assert.deepEqual(all, { ok: true, missing: [] });
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('candidateStatus: missing setup ⇒ FAIL naming it; an old receipt without setup is read as before', () => {
  const s = C.candidateStatus(rec({ setup: { ok: false, missing: ['TEST_PG_CONTAINER not set'] } }), SHA);
  assert.equal(s.status, 'FAIL');
  assert.match(s.why, /TEST_PG_CONTAINER/);
  assert.equal(C.candidateStatus(rec({ setup: { ok: true, missing: [] } }), SHA).status, 'PASS');
  assert.equal(C.candidateStatus(rec(), SHA).status, 'PASS');
});

test('candidateStatus: a partial run with missing setup stays NOT_RUN (partial is never judged on setup)', () => {
  assert.equal(C.candidateStatus(rec({ partial: true, setup: { ok: false, missing: ['LEAN04_APP_DIRS not set'] } }), SHA).status, 'NOT_RUN');
});

// G22: `trust-scoreboard --run` refused (exit 2, missing environment) or exiting without writing evidence must not let an older evidence file stand in.
const R = await import(new URL('../../../tools/candidate-review.mjs', import.meta.url).href);
test('trustRunVerdict: refused or no evidence written ⇒ a reason naming what is missing; a real run ⇒ null', () => {
  const refused = R.trustRunVerdict({ exit: 2, wrote: false, out: '✗ thiếu OPENSILK_CAKE_DIR — cần cho: T01.x\n✗ container oc-test-pg không chạy được pg_dump — cần cho: T05\nChưa đo gì.' });
  assert.match(refused, /refused/);
  assert.match(refused, /OPENSILK_CAKE_DIR/);
  assert.match(refused, /pg_dump/);
  assert.match(R.trustRunVerdict({ exit: 1, wrote: false, out: '✗ rubric: x\nKẾT LUẬN: KHÔNG ĐẠT (thước đo sai)' }), /without writing evidence/);
  assert.match(R.trustRunVerdict({ exit: null, wrote: false, out: '' }), /without writing evidence/);
  assert.equal(R.trustRunVerdict({ exit: 1, wrote: true, out: 'KẾT LUẬN: KHÔNG ĐẠT' }), null, 'a measured fail is a result, not a missing run');
  assert.equal(R.trustRunVerdict({ exit: 0, wrote: true, out: '' }), null);
  const n = R.trustNotRun('x');
  assert.deepEqual(n, { trust: { result: 'not_run', why: 'x' }, t09: { result: 'not_run', why: 'x' } });
});
