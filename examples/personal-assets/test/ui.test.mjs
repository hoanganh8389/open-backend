// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-04 10:47 AM Johnny Chu - Chu Hoàng Anh] DX-UI — the real-browser check inside `pnpm test`: starts the MOCKUP (no database), drives headless Edge / Chrome through
//   browser-check.mjs: menu stacked + footer bottom right (L-151), hover visible + primary button contrast (L-148), search box follows the URL (L-150), form flows.
//   No browser on the machine ⇒ the test is SKIPPED with the reason (a skip is not a pass). Export downloads need the running app: covered by browser-check in app mode.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { core } from '../core.mjs';
// [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] L-305 — mockup trên cổng trống: cổng bị giành (EADDRINUSE trước "MOCKUP ready") ⇒ cổng mới, thử lại (tối đa 5 lần), có dòng [port-retry]
// [2026-12-31 12:48 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-328 BC-03 — helper from the template's own test folder (the core's copy is missing in cores ≤ v0.9.18; a path out of the folder breaks TPL-5)
import { startOnFreePort } from './_port-retry.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const browser = [process.env.EDGE, 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/chromium', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => p && existsSync(p));

test('mockup in a real browser: layout, hover contrast, search box, form flows', { skip: !browser && 'no Edge / Chrome on this machine (set EDGE=…)', timeout: 120000 }, async () => {
  const env = { ...process.env, PA_NO_ENV_FILE: '1' }; delete env.DATABASE_URL;
  const st = await startOnFreePort((p) => spawn(process.execPath, [path.join(here, '..', 'run.mjs'), 'preview', '--port', String(p)], { env }), { ready: /MOCKUP ready/, label: 'personal-assets mockup' });
  const { port, child: srv } = st;
  try {
    assert.match(st.out(), /MOCKUP ready/, `mockup did not start:\n${st.out()}`);
    const r = spawnSync(process.execPath, [path.join(here, 'browser-check.mjs'), `http://127.0.0.1:${port}/`, '--out', mkdtempSync(path.join(tmpdir(), 'pa-ui-'))], { encoding: 'utf8', timeout: 100000 });
    const res = JSON.parse(r.stdout);
    assert.equal(res.ok, true, `${res.error}\n${JSON.stringify(res.steps.filter((s) => !s.ok))}`);
    const names = res.steps.map((s) => s.name);
    for (const n of ['search-box-follows-url', 'totals-and-multisort', 'sheets-are-overlays', 'layout-sidebar-footer', 'hover-visible']) assert.ok(names.includes(n), `step ${n} ran`);
    assert.ok(res.steps.find((s) => s.name === 'hover-visible').detail.primaryButton.contrast >= 4.5);
  } finally { srv.kill(); }
});
