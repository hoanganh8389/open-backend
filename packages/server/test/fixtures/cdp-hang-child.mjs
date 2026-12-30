// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 08:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — a browser test that is made to hang, run as a child by cdp-hang.test.mjs (not picked up by the suite glob: it lives in fixtures/).
//   CDP_HANG_MODE=call  — the page's main thread is put in an endless loop, so the browser never answers the next Runtime.evaluate (a CDP response that never comes);
//                         `until` must fail at its own deadline and `after` closes the browser.
//   CDP_HANG_MODE=guard — the test awaits forever with no test timeout and no `after`; only `guardFile` can end the file, and it must take the browser with it.
//   The browser's pid and profile folder are written to CDP_HANG_OUT first, so the parent can check nothing of it is left.
import { test, after } from 'node:test';
import { writeFileSync } from 'node:fs';
import { findBrowser, launch, guardFile } from './cdp.mjs';

const mode = process.env.CDP_HANG_MODE;
if (mode === 'guard') guardFile(Number(process.env.CDP_HANG_GUARD_MS ?? 6000), 'cdp-hang-child');
let b = null;
if (mode === 'call') after(async () => { await b?.close(); });

test(`hang (${mode})`, { timeout: mode === 'call' ? 20000 : 0 }, async () => {
  b = await launch(findBrowser(), { callMs: 2000 });
  writeFileSync(process.env.CDP_HANG_OUT, JSON.stringify({ pid: b.pid, profile: b.profile }));
  if (mode === 'call') {
    await b.js('(setTimeout(() => { for (;;) {} }, 0), true)'); // after this answer, the page never runs anything again
    await b.until('true', 'an answer that never comes', 5000);
  }
  else await new Promise(() => {});
});
