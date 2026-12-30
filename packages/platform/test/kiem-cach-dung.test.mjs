// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 12:21 AM Johnny Chu - Chu Hoàng Anh] OB-L1 — tools/kiem-cach-dung.mjs: dòng cách dùng ở đầu tệp được chạy đúng như viết, bỏ cờ tuỳ chọn.
//   Đỏ trước: silk-ref cũ (trước bản sửa L-277, 7802c2c8^) thoát 2 ở dạng `ref <id>` không --at ⇒ máy kiểm báo ĐỎ; silk-ref hiện tại ⇒ ĐẠT.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../../..', import.meta.url));
const K = await import('../../../tools/kiem-cach-dung.mjs');
const git = (cwd, ...a) => spawnSync('git', a, { cwd, encoding: 'utf8' });

test('usage lines: optional [...] dropped, <...> kept, prose and shell redirections end the line', () => {
  const src = [
    '#!/usr/bin/env node',
    '//   node tools/x.mjs ref <id> [--at <ref>]      in tham chiếu',
    '//   node tools/x.mjs --check [--json] kiểm tệp',
    '//   `node tools/x.mjs --json >/dev/null` trong cổng',
    "import fs from 'node:fs';",
    '//   node tools/x.mjs not-in-header',
  ].join('\n');
  assert.deepEqual(K.usageLines('x.mjs', src).map((l) => [l.doc, l.args.join(' ')]), [
    ['ref <id> [--at <ref>]', 'ref <id>'],
    ['--check [--json]', '--check'],
    ['--json', '--json'],
  ]);
});

test('plan: skip and gate keep their reason, a placeholder needs a declared value, a missing precondition is a listed SKIP', () => {
  const line = { file: 'x.mjs', doc: 'ref <id> [--at <ref>]', args: ['ref', '<id>'] };
  assert.equal(K.plan(line, { tools: {} }).kind, 'skip');
  assert.match(K.plan(line, { tools: {} }).reason, /needs a declared value for <id>/);
  assert.deepEqual(K.plan(line, { tools: { 'x.mjs': { values: { '<id>': 'a.b' } } } }), { kind: 'run', argv: ['ref', 'a.b'] });
  assert.equal(K.plan(line, { tools: { 'x.mjs': { values: { '<id>': 'a.b' } } }, gate: ['x.mjs ref <id>'] }).kind, 'gate');
  assert.equal(K.plan(line, { tools: { 'x.mjs': { lines: { 'ref <id> [--at <ref>]': { skip: 'needs a database' } } } } }).reason, 'needs a database');
  const need = { needs: { p: { path: 'khong-co-thu-muc-nay', reason: 'needs p' } }, tools: { 'x.mjs': { needs: 'p', values: { '<id>': 'a' } } } };
  assert.deepEqual(K.plan(line, need), { kind: 'skip', reason: 'precondition: needs p' });
  assert.equal(K.preconditionMet({ env: 'KCD_TEST_DIR', file: 'package.json' }, { KCD_TEST_DIR: root }), true);
  assert.equal(K.preconditionMet({ env: 'KCD_TEST_DIR', file: 'khong-co.json' }, { KCD_TEST_DIR: root }), false);
});

test('runLine: a default path that exits 2 is red, a declared refusal passes, a line that writes is red and the tree is put back', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'kcd-'));
  try {
    git(dir, 'init', '-q');
    mkdirSync(path.join(dir, 'tools'));
    writeFileSync(path.join(dir, 'kept.txt'), 'a\n');
    const T = path.join(dir, 'tools');
    // L-277 shape: the documented form without the optional flag falls into the usage branch
    writeFileSync(path.join(T, 'bug.mjs'), "if (!process.argv.includes('--at')) { console.error('dùng: bug.mjs ref <id> --at <ref>'); process.exit(2); }\n");
    writeFileSync(path.join(T, 'ok.mjs'), 'process.exit(0);\n');
    writeFileSync(path.join(T, 'refuse.mjs'), 'process.exit(3);\n');
    writeFileSync(path.join(T, 'writes.mjs'), "import fs from 'node:fs'; fs.writeFileSync('kept.txt', 'b\\n'); fs.writeFileSync('new.txt', 'x');\n");
    git(dir, 'add', '.'); git(dir, '-c', 'user.email=t@t', '-c', 'user.name=t', 'commit', '-qm', 'init');
    const run = (file, p = { kind: 'run', argv: ['ref', 'a'] }) => K.runLine(T, p, { file, doc: 'ref <id>', args: ['ref', '<id>'] }, { cwd: dir, timeout: 20_000 });
    const bug = run('bug.mjs');
    assert.equal(bug.status, 'FAIL'); assert.equal(bug.exit, 2); assert.match(bug.why, /usage refusal on a documented form/);
    assert.equal(run('ok.mjs').status, 'PASS');
    assert.equal(run('refuse.mjs').status, 'FAIL');
    assert.equal(run('refuse.mjs', { kind: 'run', argv: [], refusal: { exit: 3, reason: 'documented' } }).status, 'PASS');
    const w = run('writes.mjs');
    assert.equal(w.status, 'FAIL'); assert.match(w.why, /changed the git tree.*restored/);
    assert.equal(git(dir, 'status', '--porcelain').stdout, '', 'the writing line is undone so the next line reads the real tree');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('red before: the old silk-ref (before the L-277 fix) is red on `ref <id>`; the current one passes', (t) => {
  if (git(root, 'cat-file', '-e', '7802c2c8^').status !== 0) { t.skip('commit 7802c2c8 is not in this clone (shallow) — SKIP, not a pass'); return; }
  const dir = mkdtempSync(path.join(tmpdir(), 'kcd-old-'));
  const wt = path.join(dir, 'wt');
  try {
    assert.equal(git(root, 'worktree', 'add', '--detach', '-q', wt, '7802c2c8^').status, 0);
    const rows = (toolsDir) => JSON.parse(spawnSync(process.execPath, [path.join(root, 'tools/kiem-cach-dung.mjs'), '--tools', toolsDir, '--only', 'silk-ref.mjs', '--no-changelog', '--json'], { cwd: root, encoding: 'utf8' }).stdout).rows;
    const oldRef = rows(path.join(wt, 'tools')).find((r) => r.doc.startsWith('ref '));
    assert.equal(oldRef.status, 'FAIL'); assert.equal(oldRef.exit, 2);
    const nowRef = rows(path.join(root, 'tools')).find((r) => r.doc.startsWith('ref '));
    assert.equal(nowRef.status, 'PASS');
  } finally {
    if (existsSync(wt)) git(root, 'worktree', 'remove', '--force', wt);
    rmSync(dir, { recursive: true, force: true });
  }
});
