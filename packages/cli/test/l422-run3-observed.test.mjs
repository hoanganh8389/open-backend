// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 07:08 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-422 — measure-run3 wrote a v0.9.19 record with an empty observedBefore (run without --observed),
//   which lf05-run.test.mjs then refuses. The tool's run condition is the test's condition: no --observed ⇒ refuse before any work (no pack, no database).
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCRIPT = path.join(HERE, '..', 'scripts', 'measure-run3.mjs');
const tmp = mkdtempSync(path.join(tmpdir(), 'l422-'));
after(() => rmSync(tmp, { recursive: true, force: true }));
// an admin URL nothing listens on, and an empty --rel folder: if the tool goes past its argument check it fails on something else, never writes a record
const run = (...extra) => spawnSync(process.execPath, [SCRIPT, '--admin-url', 'postgres://u:p@127.0.0.1:1/x', '--rel', tmp, '--runs', '1', '--modes', 'warm', '--out', path.join(tmp, 'out'), ...extra],
  { encoding: 'utf8', timeout: 60_000, env: { ...process.env, TEST_DATABASE_URL: '' } });

test('L-422 measure-run3 without --observed refuses before any work and writes no record', () => {
  const r = run();
  assert.notEqual(r.status, 0, r.stdout + r.stderr);
  assert.match(r.stderr, /--observed/, r.stderr);
  assert.match(r.stderr, /what you saw before the runs/, r.stderr);
  assert.ok(!existsSync(path.join(tmp, 'out.json')), 'no record written');
});

test('L-422 an empty --observed value is refused the same way', () => {
  const r = run('--observed', '  ');
  assert.notEqual(r.status, 0); assert.match(r.stderr, /--observed/);
});
