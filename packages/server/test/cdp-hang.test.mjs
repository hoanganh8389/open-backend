// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 08:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — the browser-test driver cannot hang a run any more, proven on a real headless browser (OB-L0 2026-12-30: ob08-console-browser held a
//   full-suite run for 10+ hours after "p2 cancel", msedge.exe still alive):
//   1) a CDP response that never comes ⇒ the test fails within its own limit (not the runner's) with "no answer from the browser", and no msedge of it is left;
//   2) a test that awaits forever with no limit and no `after` ⇒ `guardFile` ends the file, exit 1, and no msedge of it is left.
//   Each case runs fixtures/cdp-hang-child.mjs as its own process and then looks for any process whose command line holds that browser's profile folder.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findBrowser } from './fixtures/cdp.mjs';

const BIN = findBrowser();
const skip = BIN ? false : 'no Chromium browser found (set BROWSER to Edge or Chrome)';
const CHILD = fileURLToPath(new URL('./fixtures/cdp-hang-child.mjs', import.meta.url));

/** Processes still running whose command line names `profile` (the browser and all its helpers carry --user-data-dir). */
function leftOver(profile) {
  const needle = path.basename(profile);
  if (process.platform === 'win32') {
    const r = spawnSync('powershell', ['-NoProfile', '-Command',
      `@(Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*${needle}*' -and $_.Name -ne 'powershell.exe' }).Count`], { encoding: 'utf8', windowsHide: true });
    return Number(r.stdout.trim());
  }
  const r = spawnSync('ps', ['-eo', 'args'], { encoding: 'utf8' });
  return r.stdout.split('\n').filter((l) => l.includes(needle) && !l.includes('ps -eo')).length;
}

function runChild(mode, extra = {}) {
  const out = path.join(mkdtempSync(path.join(tmpdir(), 'oc-hang-')), 'pid.json');
  const t0 = Date.now();
  const ch = spawn(process.execPath, [CHILD], { env: { ...process.env, CDP_HANG_MODE: mode, CDP_HANG_OUT: out, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
  let text = '';
  ch.stdout.on('data', (d) => { text += d; }); ch.stderr.on('data', (d) => { text += d; });
  const hard = setTimeout(() => ch.kill('SIGKILL'), 90000); // the old driver would wait here for ever; the test itself must not
  return new Promise((res) => ch.on('exit', (code) => { clearTimeout(hard); res({ code, ms: Date.now() - t0, text, info: existsSync(out) ? JSON.parse(readFileSync(out, 'utf8')) : null }); }));
}

test('a CDP answer that never comes fails the test within its limit and leaves no browser behind', { skip, timeout: 120000 }, async () => {
  const r = await runChild('call');
  assert.ok(r.info, `the child launched a browser\n${r.text.slice(-800)}`);
  assert.notEqual(r.code, 0, 'the hung test fails');
  assert.match(r.text, /timeout: an answer that never comes/);
  assert.match(r.text, /Runtime\.evaluate: no answer from the browser in \d+ ms/);
  assert.ok(r.ms < 30000, `ended in ${r.ms} ms (until 5 s + call 2 s + launch), not at the runner's limit`);
  await new Promise((s) => setTimeout(s, 1000));
  assert.equal(leftOver(r.info.profile), 0, 'no msedge / chrome process of that profile is left');
});

test('a test that awaits forever is ended by guardFile, exit 1, and its browser is killed', { skip, timeout: 120000 }, async () => {
  const r = await runChild('guard', { CDP_HANG_GUARD_MS: '8000' });
  assert.ok(r.info, `the child launched a browser\n${r.text.slice(-800)}`);
  assert.equal(r.code, 1);
  assert.match(r.text, /cdp-hang-child: still running after 8000 ms — killing 1 browser\(s\)/);
  assert.ok(r.ms < 40000, `ended in ${r.ms} ms`);
  await new Promise((s) => setTimeout(s, 1000));
  assert.equal(leftOver(r.info.profile), 0, 'no msedge / chrome process of that profile is left');
});
