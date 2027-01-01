// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 12:25 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — a compose test killed before its finally (a stopped gate, a caller timeout) left its stack
//   up: rtlc5a775d (rtlogin-compose) ran on after a stopped gate on 2026-12-31. Every compose test now tears down from finally, from the exit / signal hook, and
//   sweeps its own old stacks at the next start (fixtures/compose-stack.mjs, the lf11-compose-proxy pattern of #1372). No Docker here.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { STACKS, staleOwnProjects } from './fixtures/compose-stack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const H = 3600_000;
const NOW = Date.parse('2027-01-01T00:00:00Z');
const row = (project, dir, ageH) => ({ project, workingDir: dir, created: NOW - ageH * H });
const CASES = [
  ['rtlc', 'rtlc5a775d', 'C:\\Users\\Admin\\AppData\\Local\\Temp\\oc-rtlc-nt7QYo\\app'],
  ['obt15', 'obt15a1b2c3', '/tmp/oc-ob15-xYz/app'],
  ['bkc', 'bkca1b2c3', 'C:\\Temp\\oc-bkc-q1\\app'],
  ['lf11', 'oclf11cpxa1b2c3', 'C:\\Temp\\oc-lf11-cpx-ab12\\app'],
];

for (const [key, project, dir] of CASES) {
  test(`sweep ${key}: its old stack is taken down, a young one is left, another test's or a foreign stack is never touched`, () => {
    const rule = STACKS[key];
    assert.deepEqual(staleOwnProjects([row(project, dir, 3)], NOW, 2 * H, rule), [project]);
    assert.deepEqual(staleOwnProjects([row(project, dir, 0.5)], NOW, 2 * H, rule), []);
    assert.deepEqual(staleOwnProjects([row(project, 'D:\\projects\\open-ketoan', 100), row(`${project}0`, dir, 100), row('openketoan', dir, 100)], NOW, 2 * H, rule), []);
    for (const [other, op, od] of CASES) if (other !== key) assert.deepEqual(staleOwnProjects([row(op, od, 100)], NOW, 2 * H, rule), [], `${key} must not take ${other}'s stack`);
  });
}

test('teardownOnce: a run that exits before its finally still runs the teardown, once', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'compose-stack-'));
  const mark = path.join(dir, 'down.txt');
  const src = `import { appendFileSync } from 'node:fs'; import { teardownOnce } from ${JSON.stringify(pathToFileURL(path.join(HERE, 'fixtures', 'compose-stack.mjs')).href)};
const td = teardownOnce(() => appendFileSync(${JSON.stringify(mark)}, 'down\\n'));
process.exit(3); // killed before finally`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', src], { encoding: 'utf8' });
  try {
    assert.equal(r.status, 3, r.stderr);
    assert.ok(existsSync(mark), 'the teardown ran on exit');
    assert.equal(readFileSync(mark, 'utf8'), 'down\n');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('every compose test of the server package sweeps its old stacks and tears down from the exit hook, not only from finally', () => {
  for (const f of ['rtlogin-compose', 'ob15-compose', 'backup-guide', 'lf11-compose-proxy']) {
    const s = readFileSync(path.join(HERE, `${f}.test.mjs`), 'utf8');
    assert.match(s, /sweepStale\(STACKS\.\w+/, `${f}: sweeps its own old stacks at start`);
    assert.match(s, /teardownOnce\(/, `${f}: tears down from the exit / signal hook`);
  }
});
