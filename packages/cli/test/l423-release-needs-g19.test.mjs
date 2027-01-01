// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 09:56 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-423 — owner 2027-01-01: every test file runs at the release check. The one full-suite source is the
//   G19 candidate-suite@1 receipt (tools/candidate-receipt.mjs); kiem-ban-phat-hanh requires it to be PASS on the commit the release was cut from, with zero
//   skips (a skip with a reason still blocks: no silent SKIP → PASS). --chua-g19 = checking before the suite run: a missing receipt is not an error, the command is printed.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeReleaseIn } from './_release-fixture.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const TOOL = path.join(HERE, '..', '..', '..', 'tools', 'kiem-ban-phat-hanh.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'l423-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
const COMMIT = 'a'.repeat(40); // makeReleaseIn's default source commit
const rel = path.join(tmp, 'rel'); mkdirSync(rel); makeReleaseIn(rel, '7.7.7', { commit: COMMIT });

const file = (f, o = {}) => ({ file: f, status: 'pass', tests: 2, pass: 2, fail: 0, skipped: 0, skips: [], ms: 10, ...o });
const receipt = (o = {}) => ({ schema: 'candidate-suite@1', commit: COMMIT, clean: true, partial: false, build: { ok: true }, gate: { ok: true, line: 'ĐẠT' },
  suite: { files: [file('packages/a/test/x.test.mjs'), file('packages/a/test/y.test.mjs')] }, ...o });
let n = 0;
const put = (rec) => { const p = path.join(tmp, `r${n++}.json`); writeFileSync(p, JSON.stringify(rec)); return p; };
const check = (...extra) => {
  const r = spawnSync(process.execPath, [TOOL, rel, '--json', '--chua-ky', ...extra], { encoding: 'utf8' });
  let out = null; try { out = JSON.parse(r.stdout.trim().split('\n').pop()); } catch { /* shown by the assertion */ }
  return { ...r, out, g19: (out?.errors ?? []).filter((e) => /G19|candidate/.test(e)) };
};

test('L-423 no G19 receipt ⇒ the release check fails and names the command that makes one', () => {
  const r = check();
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.equal(r.g19.length, 1, JSON.stringify(r.out));
  assert.match(r.g19[0], /candidate-receipt\.mjs --commit aaaaaaaaaaaa/);
});

test('L-423 --chua-g19 before the suite run: a missing receipt is not an error, the command is printed', () => {
  const r = check('--chua-g19');
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /candidate-receipt\.mjs --commit/);
});

test('L-423 a PASS receipt on the release commit with no skips passes', () => {
  const r = check('--g19', put(receipt()));
  assert.equal(r.status, 0, r.stdout + r.stderr);
  assert.deepEqual(r.g19, []);
});

test('L-423 a skip blocks the release even with a reason', () => {
  const rec = receipt({ suite: { files: [file('packages/a/test/x.test.mjs'), file('packages/a/test/z.test.mjs', { skipped: 1, skips: [{ name: 'needs pg_dump', reason: 'no container' }] })] } });
  const r = check('--g19', put(rec));
  assert.equal(r.status, 1);
  assert.match(r.g19.join('\n'), /1 skip.*packages\/a\/test\/z\.test\.mjs/s);
});

test('L-423 a failing file, a stale commit, a partial run and a dirty checkout all fail (a receipt given with --chua-g19 is still checked)', () => {
  const bad = [
    [receipt({ suite: { files: [file('packages/a/test/x.test.mjs', { status: 'fail', fail: 1, pass: 1 })] } }), /not passing/],
    [receipt({ commit: 'b'.repeat(40) }), /stale/],
    [receipt({ partial: true }), /partial/],
    [receipt({ clean: false }), /not clean/],
  ];
  for (const [rec, why] of bad) {
    const r = check('--chua-g19', '--g19', put(rec));
    assert.equal(r.status, 1, `${why}: ${r.stdout}`);
    assert.match(r.g19.join('\n'), why);
  }
});
