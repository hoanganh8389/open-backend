// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 01:06 AM Johnny Chu - Chu Hoàng Anh] OB-L2 L-392 — a guide run that hits its cap stops its container and keeps its log; the app is copied in.
//   The guide here only prints and sleeps (no network, a few seconds). L392_OLD_RUNNER=1 runs the same case with the runner backup-guide used before
//   (docker run --rm -v <app>:/app with a spawnSync timeout): red, because the container keeps running after the cap.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { containerExists, runGuideContainer } from './fixtures/guide-container.mjs';

const IMAGE = 'node:24.15.0-bookworm';
const info = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
const skip = info.status !== 0 ? 'Docker is not running' : spawnSync('docker', ['image', 'inspect', IMAGE], { encoding: 'utf8' }).status !== 0 ? `image ${IMAGE} is not on this machine` : false;

/** The runner backup-guide used before L-392, kept here only to show the red case. */
function oldRunner({ app, timeoutMs }) {
  const name = `oc-guide-old-${process.pid}-${randomBytes(3).toString('hex')}`;
  const r = spawnSync('docker', ['run', '--rm', '--name', name, '-v', `${app}:/app`, IMAGE, 'bash', '/app/guide.sh'], { encoding: 'utf8', timeout: timeoutMs });
  return { status: r.status, out: `${r.stdout}\n${r.stderr}`, timedOut: r.error?.code === 'ETIMEDOUT', name };
}

test('L-392: a guide run over its cap is stopped and removed before returning, and its log shows where it stopped', { skip, timeout: 180_000 }, async () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l392-')));
  const app = path.join(tmp, 'app'); mkdirSync(app);
  writeFileSync(path.join(app, 'guide.sh'), 'echo "=== step one"\nsleep 120\necho "=== never"\n');
  const run = process.env.L392_OLD_RUNNER === '1' ? oldRunner : runGuideContainer;
  let r;
  try {
    // the image start can take a few seconds on a loaded machine; the guide itself sleeps for two minutes
    r = run({ app, image: IMAGE, timeoutMs: 15_000 });
    assert.equal(r.timedOut, true, `the run hit its cap: ${r.out.slice(-500)}`);
    assert.equal(containerExists(r.name), false, `container ${r.name} is gone when the runner returns (stopped, not left running over the app)`);
    assert.match(r.out, /=== step one/, 'the log of the stopped run is kept');
    assert.doesNotMatch(r.out, /=== never/);
  } finally {
    if (r?.name) spawnSync('docker', ['rm', '-f', r.name], { encoding: 'utf8' });
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('L-392: the app is copied into the container (no bind mount): a file the guide writes stays in the container, not on the host', { skip, timeout: 180_000 }, () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-l392-')));
  const app = path.join(tmp, 'app'); mkdirSync(app);
  writeFileSync(path.join(app, 'guide.sh'), 'cat /app/marker.txt\necho made > /app/written.txt\necho "=== done"\n');
  writeFileSync(path.join(app, 'marker.txt'), 'copied-in\n');
  try {
    const r = runGuideContainer({ app, image: IMAGE, timeoutMs: 120_000 });
    assert.equal(r.status, 0, r.out);
    assert.match(r.out, /copied-in/);
    assert.match(r.out, /=== done/);
    assert.equal(spawnSync('node', ['-e', `process.exit(require('fs').existsSync(${JSON.stringify(path.join(app, 'written.txt'))}) ? 1 : 0)`]).status, 0, 'nothing written back to the host folder');
    assert.equal(containerExists(r.name), false);
  } finally { rmSync(tmp, { recursive: true, force: true }); }
});
