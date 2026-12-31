// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 01:34 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 p7 p8 — the BUILT console in a real headless browser, against the sample app on real Fastify + Postgres:
//   p7 — every ops screen (p1 Files, p2 Jobs, p3 Events, p4 Logs, p5 Playground) shows its own loading · empty · error with code (and Retry) · no permission states, and
//        its write buttons are locked with the reason when the signed-in person lacks the write permission;
//   p8 — at phone width (390 px) the layout collapses as the mockup shows: one column, no sideways scroll, tables as cards with their labels, 44 px buttons, sheets from the
//        bottom; at 1400 px the same screens keep their table heads (so the phone check can fail).
//   The states are made by answering the screen's own read request in the browser (hold it, answer 500 / 403, or empty the real answer); the server's own refusals are
//   tested in ob08-console.test.mjs. Needs TEST_DATABASE_URL and a Chromium browser (BROWSER, or Edge / Chrome at the usual path); without one it says so and skips.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { csdlMoi, skip as noDb } from '../../platform/test/_csdl.mjs';
import { findBrowser, launch, guardFile } from './fixtures/cdp.mjs';
import { mkdtempSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module'; // [2026-12-31 01:58 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — pg for the step-up reset

const BIN = findBrowser();
const skip = noDb || (BIN ? false : 'no Chromium browser found (set BROWSER to Edge or Chrome)');
// [2026-12-30 08:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — every wait has a limit (OB-L0 2026-12-30: this file held a full-suite run with --test-timeout=0 for 10+ hours after
//   "p2 cancel", msedge alive): each CDP call ≤ 20 s (fixtures/cdp.mjs), each test ≤ TEST_MS, the hooks ≤ HOOK_MS, the whole file ≤ FILE_MS (then the browser is killed, exit 1)
const TEST_MS = 90_000; const HOOK_MS = 120_000; const FILE_MS = 8 * 60_000;
if (!skip) guardFile(FILE_MS, 'ob08-console-browser.test.mjs');

let server = null; let b = null; let origin = ''; let dbUrl = ''; let owner = null; // [2026-12-30 07:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — the app's migration folder, the collections folder (dev) and the owner's password (step-up)
const migDir = mkdtempSync(path.join(tmpdir(), 'ob08-mig-')); const colDir = mkdtempSync(path.join(tmpdir(), 'ob08-col-')); // [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — the test writes a new event while the Recent tab polls
const text = (s) => `document.body.innerText.includes(${JSON.stringify(s)})`;
const main = (sel) => `!!document.querySelector('.oc-main ${sel}')`;

before(async () => {
  if (skip) return;
  process.env.INSPECTOR = 'dev'; // p4 needs recent requests (the test env leaves the inspector off)
  const url = await csdlMoi('oc_t_console_browser');
  const F = await import('./fixtures/console-fixture.mjs');
  const who = await F.seedConsoleApp(url);
  dbUrl = url; owner = who.owner;
  // [2026-12-31 12:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 SCHEMA-HOLD-ALLOW — no pending migration here: since L-307 a pending one holds every other write, so the m tests add it themselves, after the other writes
  // [2026-12-30 06:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — dead deliveries of the job obc.export (2) and the subscriber obc.audit-copy (1), so p3b and the Jobs badge have rows
  await F.seedDead(url, { consumer: 'obc.export', type: 'core.jobs.run', n: 2, error: `boom-g5 ${'x'.repeat(300)} tail-g5` });
  await F.seedDead(url, { consumer: 'obc.audit-copy', n: 1, error: 'boom-g5-audit' });
  // [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — evidence for p4b: 52 accepted rows (more than one page of 50) and 2 refused ones; their "after" value must only show when a row is opened
  await F.seedEvidence(url, { action: 'obc.g7.probe', n: 52, after: { note: 'g7-after-value' } });
  await F.seedEvidence(url, { action: 'obc.g7.refused', actor: 'apikey:2', n: 2, ok: false, code: 'FORBIDDEN', after: { note: 'g7-after-value' } });
  server = await F.consoleServer({ actions: await F.opsActions(), files: { uploads: [{ key: 'note', docType: 'obc.note', permission: 'documents:write' }] },
    migrations: [{ name: 'app', dir: migDir }], collectionsDir: colDir }); // [2026-12-30 07:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5
  await server.start({ port: 0, host: '127.0.0.1' });
  origin = `http://127.0.0.1:${server.app.server.address().port}`;
  b = await launch(BIN);
  await b.viewport(1400, 900);
  await b.navigate(`${origin}/signin/`);
  await b.until(`!!document.querySelector('input[name=email]')`, 'sign-in form');
  const fill = (sel, v) => b.js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  if (await b.js(`!!document.querySelector('input[name=tenantCode]')`)) await fill('input[name=tenantCode]', who.owner.tenantCode);
  await fill('input[name=email]', who.owner.email); await fill('input[name=password]', who.owner.password);
  await b.js(`(document.querySelector('form button[type=submit]').click(), true)`);
  await b.until(`!!document.querySelector('.oc-nav')`, 'console after sign-in');
  // one real request for p4 to list, then let the routes of the caller load once (the client caches them)
  await b.js(`(location.hash = '#/collections', true)`); await b.until(text('obc.note'), 'collections');
}, { timeout: HOOK_MS });
// [2026-12-30 08:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — the browser is killed first and always (even when a test failed or timed out); the server gets 15 s to close
after(async () => {
  try { await b?.close(); } finally { await Promise.race([server?.close().catch(() => {}), new Promise((r) => setTimeout(r, 15000).unref())]); }
}, { timeout: HOOK_MS });

// Each ops screen, the read request it makes on opening, what "ready" looks like, how the real answer is emptied and what the empty state then says.
const SCREENS = [
  { frame: 'p1 Files', hash: '#/files', url: '*/api/v1/files/targets*', perm: 'documents:read', ready: text('Pick a target and a record'),
    empty: (d) => ({ ...d, targets: [] }), emptyText: 'No upload target applies to you' },
  { frame: 'p2 Jobs', hash: '#/jobs', url: '*/api/v1/jobs*', perm: 'documents:read', ready: text('Daily digest'),
    empty: (d) => ({ ...d, items: [] }), emptyText: 'No job or schedule' },
  { frame: 'p3 Events', hash: '#/events', url: '*/api/v1/system/events*', perm: 'reports:read', ready: text('obc.audit-copy'),
    empty: (d) => ({ ...d, subscribers: [], consumers: [] }), emptyText: 'No receiver and no delivery' },
  // [2026-12-30 06:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b Dead tab
  { frame: 'p3b Dead', hash: '#/events?tab=dead', url: '*/api/v1/system/events/dead*', perm: 'reports:read', ready: text('boom-g5-audit'),
    empty: (d) => ({ ...d, items: [], nextCursor: null }), emptyText: 'No dead delivery' },
  // [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c Recent tab
  { frame: 'p3c Recent', hash: '#/events?tab=recent', url: '*/api/v1/system/events/recent*', perm: 'reports:read', ready: main('td[data-l="From module"]'),
    empty: (d) => ({ ...d, items: [], nextCursor: null }), emptyText: 'No domain event yet' },
  // [2026-12-30 07:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — m2 plan (m4 states)
  // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — intercepts follow the route move to /api/v1/migrations/* (#1252)
  { frame: 'p4 Logs', hash: '#/logs', url: '*/api/v1/system/inspect/traces*', perm: 'devtools:read', ready: text('Inspector mode'),
    empty: (d) => ({ ...d, enabled: false, traces: [] }), emptyText: 'The inspector is off on this server' },
  // [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b evidence list
  { frame: 'p4b Evidence', hash: '#/logs?tab=evidence', url: '*/api/v1/evidence', perm: 'devtools:read', ready: text('obc.g7.probe'),
    empty: (d) => ({ ...d, items: [], nextCursor: null }), emptyText: 'No evidence yet' },
  { frame: 'p5 Playground', hash: '#/playground', url: '*/api/v1/openapi.json*', perm: null, ready: text('operations in your OpenAPI document'),
    empty: (d) => ({ ...d, paths: {} }), emptyText: 'Your OpenAPI document lists no operation.' },
];

/** Leave the screen (the API page reads only the cached routes), set up the answer, open the screen. */
async function open(s, stage, handler) {
  await b.js(`(location.hash = '#/api', true)`); await b.until(text('action'), 'neutral page');
  const off = await b.intercept(s.url, stage, (p, api) => (p.request.method === 'GET' ? handler(p, api) : api.continue()));
  await b.js(`(location.hash = ${JSON.stringify(s.hash)}, true)`);
  return off;
}

// [2026-12-31 12:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 SCHEMA-HOLD-ALLOW — the four states of one screen, as a function: SCREENS here, the Migrations screen (M2) later with its pending file
function p7Tests(s) {
  test(`p7 ${s.frame}: loading, then ready from the real server`, { skip, timeout: TEST_MS }, async () => {
    const held = [];
    const off = await open(s, 'Request', (p, api) => { held.push(api); });
    await b.until(`${main('.bz-state[aria-busy=true]')}`, `${s.frame} loading`);
    await b.until(() => held.length > 0, 'the read is held');
    await new Promise((r) => setTimeout(r, 300));
    assert.ok(await b.js(main('.bz-state[aria-busy=true]')), 'still loading while the read is held');
    assert.ok(!(await b.js(s.ready)), 'nothing of the ready screen while the read is held');
    await off(); for (const a of held) await a.continue();
    await b.until(s.ready, `${s.frame} ready`);
  });

  test(`p7 ${s.frame}: empty — the screen's own empty text`, { skip, timeout: TEST_MS }, async () => {
    const off = await open(s, 'Response', async (p, api) => { const real = await api.body(); await api.fulfill(200, real.data !== undefined ? { ...real, data: s.empty(real.data) } : s.empty(real)); });
    try {
      await b.until(`${main('.bz-state-empty')} && ${text(s.emptyText)}`, `${s.frame} empty`);
    } finally { await off(); }
  });

  test(`p7 ${s.frame}: error with code and request id, Retry loads it again`, { skip, timeout: TEST_MS }, async () => {
    const off = await open(s, 'Request', (p, api) => api.fulfill(500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Something broke on the server', requestId: 'req-ob08-p7' } }));
    try {
      await b.until(`${main('.bz-state-error')} && ${text('INTERNAL_ERROR')} && ${text('req-ob08-p7')}`, `${s.frame} error`);
    } finally { await off(); }
    await b.js(`([...document.querySelectorAll('.oc-main .bz-state-error button')].find((x) => x.innerText.trim() === 'Retry')?.click(), true)`);
    await b.until(s.ready, `${s.frame} ready after Retry`);
  });

  test(`p7 ${s.frame}: no permission — the server's 403 shows the denied state`, { skip, timeout: TEST_MS }, async () => {
    const off = await open(s, 'Request', (p, api) => api.fulfill(403, { ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed', requestId: 'req-ob08-p7-403' } }));
    try {
      await b.until(`${main('.bz-state-denied')}${s.perm ? ` && ${text(s.perm)}` : ''}`, `${s.frame} denied`);
      assert.ok(!(await b.js(s.ready)));
    } finally { await off(); }
  });
}
for (const s of SCREENS) p7Tests(s);

// [2026-12-30 01:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel — p2 in the browser: Run now names the event; "Cancel this run…" opens the cancel sheet with it; the button stays off until ticked; a mistake is said in the sheet
const btn = (scope, label) => `[...document.querySelectorAll('${scope} button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)})`;
test('p2 cancel: Run now, then cancel that waiting run behind the confirmation; a second run is left waiting', { skip, timeout: TEST_MS }, async () => {
  await b.js(`(location.hash = '#/jobs', true)`); await b.until(text('Daily digest'), 'jobs');
  // [2026-12-30 06:57 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — wait for the obc.digest ROW (its text alone can show before the table is drawn)
  const digestRow = `[...document.querySelectorAll('.oc-main tbody tr')].find((r) => r.innerText.includes('obc.digest'))`;
  const runOnce = async () => {
    await b.until(`!!${digestRow}?.querySelector('button:not([disabled])')`, 'the obc.digest row with Run now');
    await b.js(`([...document.querySelectorAll('.oc-main tr')].find((r) => r.innerText.includes('obc.digest')).querySelector('button').click(), true)`); // the sample app's own schedule
    await b.until(`!!document.querySelector('[role=dialog] input[type=checkbox]')`, 'run sheet');
    await b.js(`(document.querySelector('[role=dialog] input[type=checkbox]').click(), true)`); await b.js(`(${btn('[role=dialog]', 'Run now')}.click(), true)`);
    await b.until(`!document.querySelector('[role=dialog]') && ${text('queued (event')}`, 'run queued');
  };
  await runOnce();
  await b.until(`!!${btn('.oc-main [role=status]', 'Cancel this run…')}`, 'cancel this run');
  await b.js(`(${btn('.oc-main [role=status]', 'Cancel this run…')}.click(), true)`);
  await b.until(`!!document.querySelector('[role=dialog] input[type=checkbox]')`, 'cancel sheet');
  const ev = await b.js(`document.querySelector('[role=dialog] .oc-field input').value`);
  assert.match(ev, /^[0-9a-f-]{36}$/, 'the sheet carries the event id of the run');
  assert.equal(await b.js(`${btn('[role=dialog]', 'Cancel run')}.disabled`), true, 'off until the box is ticked');
  const setInput = (i, v) => b.js(`(() => { const el = document.querySelectorAll('[role=dialog] .oc-field input')[${i}]; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await setInput(1, '2026-12-30T07:00'); await b.until(text('Fill in the event id or the cron slot, not both.'), 'both named ⇒ said in the sheet');
  await setInput(1, '');
  await b.js(`(document.querySelector('[role=dialog] input[type=checkbox]').click(), true)`);
  assert.equal(await b.js(`${btn('[role=dialog]', 'Cancel run')}.disabled`), false);
  await b.js(`(${btn('[role=dialog]', 'Cancel run')}.click(), true)`);
  await b.until(`!document.querySelector('[role=dialog]') && ${text(`Cancelled run ${ev}`)}`, 'cancelled');
  await runOnce(); // leave one run waiting for the locked check below
  await b.until(`[...document.querySelectorAll('.oc-main tr')].find((r) => r.innerText.includes('obc.digest'))?.innerText.includes('Cancel a run')`, 'a waiting run ⇒ Cancel a run…');
});

test('p7 no write permission: Run now, Replay and sampling are locked with the reason (the person reads, cannot write)', { skip, timeout: TEST_MS }, async () => {
  const READS = ['documents:read', 'reports:read', 'devtools:read'];
  const off = await b.intercept('*/api/v1/auth/me*', 'Response', async (p, api) => { const real = await api.body(); await api.fulfill(200, { ...real, data: { ...real.data, permissions: READS } }); });
  try {
    await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav')`, 'console again');
    const lockedWith = (label, perm) => `[...document.querySelectorAll('.oc-main .bz-locked')].some((l) => l.innerText.includes(${JSON.stringify(label)}) && l.innerText.includes(${JSON.stringify(`Needs ${perm}.`)}) && l.querySelector('button').disabled)`;
    await b.js(`(location.hash = '#/jobs', true)`); await b.until(`${text('Daily digest')} && ${lockedWith('Run now', 'settings:write')} && ${lockedWith('Cancel a run', 'settings:write')}`, 'Jobs: Run now and Cancel a run locked'); // [2026-12-30 01:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 cancel
    assert.equal(await b.js(`[...document.querySelectorAll('.oc-main button')].filter((x) => x.innerText.includes('Run now') && !x.disabled).length`), 0);
    await b.js(`(location.hash = '#/events', true)`); await b.until(`${text('obc.audit-copy')} && ${lockedWith('Replay', 'settings:write')}`, 'Events: Replay locked');
    await b.js(`(location.hash = '#/logs', true)`); await b.until(`${text('Inspector mode')} && [...document.querySelectorAll('.oc-main .bz-locked')].length >= 1`, 'Logs: sampling locked');
    // [2026-12-30 06:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — p3b: the Details sheet shows the dead row, its Replay is locked with the reason
    await b.js(`(location.hash = '#/events?tab=dead', true)`); await b.until(text('boom-g5-audit'), 'Dead tab');
    await b.js(`([...document.querySelectorAll('.oc-main tr')].find((r) => r.innerText.includes('boom-g5-audit')).querySelector('button').click(), true)`);
    await b.until(`[...document.querySelectorAll('[role=dialog] .bz-locked')].some((l) => l.innerText.includes('Replay this receiver') && l.innerText.includes('Needs settings:write.') && l.querySelector('button').disabled)`, 'Dead: Replay locked in the sheet');
    await b.js(`(${btn('[role=dialog]', 'Close')}.click(), true)`); await b.until(`!document.querySelector('[role=dialog]')`, 'sheet closed');
  } finally { // [2026-12-30 06:57 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — reload in finally: a failure here must not leave the read-only permissions to the next tests
    await off(); await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav')`, 'console with the real permissions');
  }
});

// [2026-12-30 06:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — the "dead N" badge on Jobs opens the Dead tab filtered to that job; F5 keeps the filter; Details shows the whole error and no payload;
//   "Replay this receiver…" opens the receivers' Replay sheet for it; the filter chip clears to every receiver
test('G5 dead badge: Jobs → Dead tab filtered to the job, F5 keeps it, Details, Replay this receiver, clear the filter', { skip, timeout: TEST_MS }, async () => {
  await b.js(`(location.hash = '#/jobs', true)`); await b.until(text('Export notes'), 'jobs');
  const link = `document.querySelector('.oc-main a.oc-dead[href="#/events?tab=dead&consumer=obc.export"]')`;
  await b.until(`!!${link} && ${link}.innerText.trim() === '2'`, 'the badge of obc.export is a link with its dead count');
  await b.js(`(${link}.click(), true)`);
  await b.until(`location.hash === '#/events?tab=dead&consumer=obc.export' && ${text('Receiver: obc.export')} && ${text('boom-g5 xxx')}`, 'filtered Dead tab');
  const rowsOf = `[...document.querySelectorAll('.oc-main tbody tr')].map((r) => r.querySelector('td:nth-child(2)').innerText.trim())`;
  assert.deepEqual(await b.js(rowsOf), ['obc.export', 'obc.export'], 'only that receiver');
  assert.ok(await b.js(`[...document.querySelectorAll('.oc-main tbody td[data-l="Last error"]')].every((td) => td.innerText.length <= 200)`), 'the table cuts the error to 200');
  await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav') && ${text('Receiver: obc.export')} && ${text('boom-g5 xxx')}`, 'F5 lands on the same filtered list');
  await b.js(`([...document.querySelectorAll('.oc-main tbody tr')][0].querySelector('button').click(), true)`);
  await b.until(`!!document.querySelector('[role=dialog]') && document.querySelector('[role=dialog]').innerText.includes('tail-g5')`, 'Details: the whole error');
  assert.ok(!(await b.js(`document.body.innerText.includes('payload-not-shown')`)), 'never the event payload');
  await b.js(`(${btn('[role=dialog]', 'Replay this receiver…')}.click(), true)`);
  await b.until(`!!document.querySelector('[role=dialog]') && document.querySelector('[role=dialog]').innerText.includes('Replay events for obc.export') && !!document.querySelector('[role=dialog] input[type=datetime-local]')`, 'the Replay sheet for that receiver');
  await b.js(`(${btn('[role=dialog]', 'Cancel')}.click(), true)`); await b.until(`!document.querySelector('[role=dialog]')`, 'closed');
  await b.js(`([...document.querySelectorAll('.oc-main button')].find((x) => x.innerText.includes('Receiver: obc.export')).click(), true)`);
  await b.until(`location.hash === '#/events?tab=dead' && ${text('All receivers')} && ${text('boom-g5-audit')}`, 'every receiver again');
});

// [2026-12-30 07:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G6 — p3c: page one is read again every 5 s (counted on the wire), a new event shows up without reload; Pause stops it, Resume starts it;
//   a hidden tab stops it; an error stops it and shows code + request id, Retry starts it again; a type link filters (URL, F5)
// [2026-12-30 08:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — G6 under the same per-test limit as the rest of the file
test('G6 recent: polled every 5 s, new events appear; Pause / Resume, hidden tab and an error stop it; the type filter lives in the URL', { skip, timeout: TEST_MS }, async () => {
  const F = await import('./fixtures/console-fixture.mjs');
  await b.js(`(location.hash = '#/events?tab=recent', true)`); await b.until(`${main('td[data-l="From module"]')} && document.querySelector('[data-poll]')?.dataset.poll === 'live'`, 'recent, live');
  let n = 0; let off = await b.intercept('*/api/v1/system/events/recent*', 'Request', (p, api) => { n += 1; return api.continue(); });
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  try {
    await F.seedDead(dbUrl, { consumer: 'obc.audit-copy', n: 1, subject: 'g6-new' });
    await wait(11_000);
    assert.ok(n >= 2 && n <= 3, `about one read every 5 s (${n} in 11 s)`);
    assert.ok(await b.js(text('g6-new:1')), 'the new event shows without reload');
    await b.js(`(${btn('.oc-main', 'Pause')}.click(), true)`); await b.until(`document.querySelector('[data-poll]')?.dataset.poll === 'paused' && !!${btn('.oc-main', 'Resume')}`, 'paused');
    n = 0; await wait(7_000); assert.equal(n, 0, 'no read while paused');
    await b.js(`(${btn('.oc-main', 'Resume')}.click(), true)`); await wait(6_500); assert.ok(n >= 1, 'Resume reads again');
    await b.js(`(Object.defineProperty(document, 'hidden', { configurable: true, get: () => true }), document.dispatchEvent(new Event('visibilitychange')), true)`);
    await b.until(`document.querySelector('[data-poll]')?.dataset.poll === 'hidden'`, 'hidden');
    n = 0; await wait(7_000); assert.equal(n, 0, 'no read while the tab is hidden');
    await b.js(`(delete document.hidden, document.dispatchEvent(new Event('visibilitychange')), true)`);
    await off();
    off = await b.intercept('*/api/v1/system/events/recent*', 'Request', (p, api) => api.fulfill(500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Poll broke', requestId: 'req-ob08-g6' } }));
    await b.until(`document.querySelector('[data-poll]')?.dataset.poll === 'failed' && ${text('req-ob08-g6')} && ${main('td[data-l="From module"]')}`, 'stopped after an error; the last rows stay');
    await off(); n = 0; off = await b.intercept('*/api/v1/system/events/recent*', 'Request', (p, api) => { n += 1; return api.continue(); });
    await wait(6_500); assert.equal(n, 0, 'no read after an error until Retry');
    await b.js(`([...document.querySelectorAll('.oc-main .bz-state-error button')].find((x) => x.innerText.trim() === 'Retry').click(), true)`);
    await b.until(`document.querySelector('[data-poll]')?.dataset.poll === 'live' && !document.querySelector('.oc-main .bz-state-error')`, 'Retry: live again');
    await wait(6_500); assert.ok(n >= 1, 'reads again after Retry');
  } finally { await off(); }
  await b.js(`([...document.querySelectorAll('.oc-main td[data-l="Type"] a')].find((x) => x.innerText.includes('core.jobs.run')).click(), true)`);
  await b.until(`location.hash === '#/events?tab=recent&type=core.jobs.run' && ${text('Type: core.jobs.run')}`, 'type filter in the URL');
  assert.ok(await b.js(`[...document.querySelectorAll('.oc-main td[data-l="Type"]')].every((td) => td.innerText.includes('core.jobs.run'))`), 'only that type');
  await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav') && ${text('Type: core.jobs.run')} && ${main('td[data-l="From module"]')}`, 'F5 keeps the filter');
  await b.js(`(location.hash = '#/api', true)`);
});

// [2026-12-31 01:58 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04 users — the console's Users screen is the core's web-shell screen on core.users.* (createServer({ auth: true }) mounts
//   them, #1293): the list from the real server, the four states of its read, one user's page, lock with a reason and the admin's password (step-up), unlock, create with a
//   temporary password (step-up, shown once). The admin's step-up time is cleared in the database first, so the core really asks for the password. Runs before the m tests
//   (their pending migration holds every other write).
const usersUrl = '*/api/v1/users?*';
const pgc = async (q, v = []) => { const c = new (createRequire(new URL('../../platform/package.json', import.meta.url))('pg').Client)({ connectionString: dbUrl }); await c.connect(); try { return (await c.query(q, v)).rows; } finally { await c.end(); } };
const noStepUp = () => pgc("UPDATE user_sessions s SET step_up_at = NULL FROM users u WHERE u.id = s.user_id AND u.email = 'owner@main.local'");
const uval = (sel, v) => b.js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); return true; })()`);
const inDialog = (s2) => `(document.querySelector('[role=dialog]')?.innerText ?? '').includes(${JSON.stringify(s2)})`;
const dialogBtn = (label) => `[...document.querySelectorAll('[role=dialog] button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)})`;
const openUsers = async () => { await b.js(`(location.hash = '#/api', true)`); await b.until(text('action'), 'neutral page'); await b.js(`(location.hash = '#/users', true)`); };
const rowBtn = (email, label) => `[...document.querySelectorAll('.oc-main tr')].find((r) => r.innerText.includes(${JSON.stringify(email)}))?.querySelectorAll('button') && [...[...document.querySelectorAll('.oc-main tr')].find((r) => r.innerText.includes(${JSON.stringify(email)})).querySelectorAll('button')].find((x) => x.innerText.trim() === ${JSON.stringify(label)})`;

test('LF-04 users: the menu has Users and the screen lists the tenant\'s users from core.users.list (no "not on this instance")', { skip, timeout: TEST_MS }, async () => {
  assert.ok(await b.js(`!!document.querySelector('.oc-nav a[href="#/users"]')`), 'Users in the menu for the admin');
  await openUsers();
  await b.until(`${text('reader@main.local')} && ${text('owner@main.local')}`, 'users list');
  assert.ok(!(await b.js(text('Not on this instance'))), 'the placeholder is gone');
});

test('LF-04 users: empty, error with code and request id, no permission — on the real list read', { skip, timeout: TEST_MS }, async () => {
  const s = { url: usersUrl, hash: '#/users' };
  let off = await open(s, 'Response', async (p, api) => { const real = await api.body(); await api.fulfill(200, { ...real, data: [] }); });
  try { await b.until(`${main('.bz-state-empty')} || ${text('No other users yet')}`, 'users empty'); } finally { await off(); }
  off = await open(s, 'Request', (p, api) => api.fulfill(500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Something broke on the server', requestId: 'req-lf04-500' } }));
  try { await b.until(`${text('INTERNAL_ERROR')} && ${text('req-lf04-500')}`, 'users error'); } finally { await off(); }
  off = await open(s, 'Request', (p, api) => api.fulfill(403, { ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed', requestId: 'req-lf04-403' } }));
  try { await b.until(`${main('.bz-state-denied')} || ${text('req-lf04-403')}`, 'users denied'); assert.ok(!(await b.js(text('reader@main.local'))), 'no row on a refusal'); } finally { await off(); }
  await openUsers(); await b.until(text('reader@main.local'), 'ready again');
});

test('LF-04 users: one user\'s page from core.users.get, back to the list', { skip, timeout: TEST_MS }, async () => {
  const [reader] = await pgc("SELECT id::text AS id FROM users WHERE email = 'reader@main.local'");
  await b.js(`(location.hash = '#/users/${reader.id}', true)`);
  await b.until(`location.hash === '#/users/${reader.id}' && ${text('reader@main.local')} && !!document.querySelector('.oc-main .bz-udetail, .oc-main [class*=udetail]')`, 'user page');
  await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav') && ${text('reader@main.local')} && location.hash === '#/users/${reader.id}'`, 'F5 keeps the user page');
});

test('LF-04 users: lock asks for a reason and, when the core says so, the admin\'s password (step-up); the row turns locked; unlock needs a reason only', { skip, timeout: TEST_MS }, async () => {
  await noStepUp();
  await openUsers(); await b.until(text('reader@main.local'), 'list');
  await b.js(`(${rowBtn('reader@main.local', 'Lock…')}.click(), true)`);
  await b.until(`!!document.querySelector('#bz-lock-reason')`, 'lock sheet');
  await uval('#bz-lock-reason', 'LF-04 browser test lock');
  await b.js(`(${dialogBtn('Lock account')}.click(), true)`);
  await b.until(`!!document.querySelector('#bz-lock-pw')`, 'the core asked for the password (step-up)');
  await uval('#bz-lock-pw', owner.password);
  await b.js(`(${dialogBtn('Lock account')}.click(), true)`);
  await b.until(`!document.querySelector('#bz-lock-reason')`, 'sheet closed after lock');
  const [r1] = await pgc("SELECT is_active FROM users WHERE email = 'reader@main.local'");
  assert.equal(r1.is_active, false, 'locked in the database');
  await b.until(`${rowBtn('reader@main.local', 'Unlock…')} !== undefined || [...document.querySelectorAll('.oc-main tr')].some((r) => r.innerText.includes('reader@main.local') && /Unlock/.test(r.innerText))`, 'row offers unlock');
  await b.js(`([...[...document.querySelectorAll('.oc-main tr')].find((r) => r.innerText.includes('reader@main.local')).querySelectorAll('button')].find((x) => /^Unlock/.test(x.innerText.trim())).click(), true)`);
  await b.until(`!!document.querySelector('#bz-lock-reason')`, 'unlock sheet');
  assert.ok(!(await b.js(`!!document.querySelector('#bz-lock-pw')`)), 'no password field for unlock');
  await uval('#bz-lock-reason', 'LF-04 browser test unlock');
  await b.js(`(${dialogBtn('Unlock')}.click(), true)`);
  await b.until(`!document.querySelector('#bz-lock-reason')`, 'sheet closed after unlock');
  const [r2] = await pgc("SELECT is_active FROM users WHERE email = 'reader@main.local'");
  assert.equal(r2.is_active, true, 'unlocked in the database');
});

test('LF-04 users: create with a temporary password — step-up asked, the password shown once, the new user listed; no unit scope offered', { skip, timeout: TEST_MS }, async () => {
  await noStepUp();
  await openUsers(); await b.until(text('reader@main.local'), 'list');
  await b.js(`([...document.querySelectorAll('.oc-main button')].find((x) => x.innerText.trim() === '＋ Create user').click(), true)`);
  await b.until(`!!document.querySelector('#bz-inv-email') && !!document.querySelector('#bz-inv-role option[value="obc_reader"]')`, 'create sheet with roles');
  await uval('#bz-inv-email', 'lf04-new@main.local'); await uval('#bz-inv-name', 'LF04 New'); await uval('#bz-inv-role', 'obc_reader');
  await b.js(`(${dialogBtn('Create user')}.click(), true)`);
  await b.until(`!!document.querySelector('#bz-inv-pw')`, 'the core asked for the password (step-up)');
  const scopes = await b.js(`[...document.querySelectorAll('[role=dialog] select')].filter((s) => /scope|phạm vi/i.test(s.getAttribute('aria-label') ?? '')).flatMap((s) => [...s.options].map((o) => o.value)).filter(Boolean)`);
  assert.deepEqual(scopes, ['tenant'], 'only the whole tenant: no unit to pick');
  await uval('#bz-inv-pw', owner.password);
  await b.js(`(${dialogBtn('Create user')}.click(), true)`);
  await b.until(inDialog('Temporary password — shown once'), 'temporary password shown once');
  await b.js(`(${dialogBtn('Done')}.click(), true)`);
  await b.until(text('lf04-new@main.local'), 'the new user in the list');
  const [n] = await pgc("SELECT must_change_password FROM users WHERE email = 'lf04-new@main.local'");
  assert.equal(n.must_change_password, true, 'must change the temporary password');
  await b.js(`(location.hash = '#/api', true)`);
});

// [2026-12-31 02:14 AM Johnny Chu - Chu Hoàng Anh] OB-L4 ROLES — the console's Roles screen is the core's web-shell screen on core.roles.* (mounted with auth, #1293): the list and matrix from
//   the real server, the states of its read, and a change that opens a high-risk permission: the core asks for step-up (#1163), the console asks for the password
//   (a wrong one is said and asked again), sends core.auth.step-up, then the same save again. The admin's step-up time is cleared first. Before the m tests.
// L-312 guard: every group and item of the console menu, written out here (not read from NAV), is in the built menu for the owner.
const MENU = [['Data', ['Collections', 'Modules', 'Migrations']], ['Access', ['Users', 'Roles', 'Rules']], ['Operate', ['Files', 'Jobs', 'Events', 'Logs', 'API Playground']],
  ['Instance', ['Settings', 'API (OpenAPI)']]];
test('L-312 guard: the built console menu has every group and every item, in order', { skip, timeout: TEST_MS }, async () => {
  const got = await b.js(`(() => { const out = []; for (const el of document.querySelector('.oc-nav').children) { if (el.classList.contains('oc-grp')) out.push([el.innerText.trim(), []]); else if (el.tagName === 'A') out.at(-1)?.[1].push(el.innerText.trim()); } return out; })()`);
  assert.deepEqual(got.map(([g, items]) => [g.toLowerCase(), items]), MENU.map(([g, items]) => [g.toLowerCase(), items]));
});

const rolesUrl = '*/api/v1/roles';
test('Roles: the menu has Roles and the screen lists the roles from core.roles.list with the matrix of one role (no "not on this instance")', { skip, timeout: TEST_MS }, async () => {
  await b.js(`(location.hash = '#/api', true)`); await b.until(text('action'), 'neutral page');
  await b.js(`(location.hash = '#/roles?role=r-support', true)`);
  await b.until(`${text('Support agent')} && !!document.querySelector('.oc-main .bz-roles-matrix tr[data-perm]')`, 'roles list + matrix');
  assert.ok(!(await b.js(text('Not on this instance'))), 'the placeholder is gone');
  await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav') && location.hash === '#/roles?role=r-support' && !!document.querySelector('.oc-main .bz-roles-detail[data-role="r-support"]')`, 'F5 keeps the role');
});

test('Roles: empty, error with code and request id, no permission — on the real list read', { skip, timeout: TEST_MS }, async () => {
  const s = { url: rolesUrl, hash: '#/roles' };
  let off = await open(s, 'Response', async (p, api) => { const real = await api.body(); await api.fulfill(200, { ...real, data: { ...real.data, roles: [] } }); });
  try { await b.until(text('No roles yet.'), 'roles empty'); } finally { await off(); }
  off = await open(s, 'Request', (p, api) => api.fulfill(500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'Something broke on the server', requestId: 'req-roles-500' } }));
  try { await b.until(`${text('INTERNAL_ERROR')} && ${text('req-roles-500')}`, 'roles error'); } finally { await off(); }
  off = await open(s, 'Request', (p, api) => api.fulfill(403, { ok: false, error: { code: 'FORBIDDEN', message: 'Not allowed', requestId: 'req-roles-403' } }));
  try { await b.until(`${main('.bz-state-denied')} || ${text('req-roles-403')}`, 'roles denied'); assert.ok(!(await b.js(text('Support agent'))), 'no role on a refusal'); } finally { await off(); }
});

test('Roles: a change that opens a high-risk permission — the core asks for step-up, the console asks for the password (wrong one said), then the same save goes through', { skip, timeout: TEST_MS }, async () => {
  await noStepUp();
  await b.js(`(location.hash = '#/api', true)`); await b.until(text('action'), 'neutral page');
  await b.js(`(location.hash = '#/roles?role=r-support', true)`);
  await b.until(`!!document.querySelector('.oc-main .bz-roles-detail[data-role="r-support"] tr[data-perm] [data-cell=allow] button')`, 'editable matrix');
  const perm = await b.js(`(() => { const r = [...document.querySelectorAll('.oc-main .bz-roles-detail tr[data-perm]')].find((tr) => /\\bhigh\\b/i.test(tr.innerText) && tr.querySelector('[data-cell=allow] button:not([disabled])[aria-pressed=false]')); return r ? r.dataset.perm : null; })()`);
  assert.ok(perm, 'a high-risk permission the owner holds and r-support does not');
  await b.js(`(document.querySelector('.oc-main tr[data-perm="${perm}"] [data-cell=allow] button').click(), true)`);
  await b.js(`(document.querySelector('.oc-main [data-act=review]').click(), true)`);
  await b.until(`!!document.querySelector('#bz-roles-reason')`, 'save sheet');
  await uval('#bz-roles-reason', 'ROLES browser test: open a high-risk permission');
  await b.js(`(document.querySelector('[data-act=save]').click(), true)`);
  await b.until(`!!document.querySelector('input[name=stepUpPassword]')`, 'the console asks for the password (the core asked for step-up)');
  await uval('input[name=stepUpPassword]', 'not-the-password');
  await b.js(`(${dialogBtn('Continue')}.click(), true)`);
  await b.until(`${text('Wrong password')} && !!document.querySelector('input[name=stepUpPassword]')`, 'a wrong password is said, asked again');
  await uval('input[name=stepUpPassword]', owner.password);
  await b.js(`(${dialogBtn('Continue')}.click(), true)`);
  await b.until(`!document.querySelector('input[name=stepUpPassword]') && !document.querySelector('#bz-roles-reason')`, 'saved, sheets closed');
  const rows = await pgc("SELECT r.permission FROM tenant_role_rules r JOIN tenant_roles t ON t.id = r.tenant_role_id AND t.tenant_id = r.tenant_id WHERE t.code = 'r-support' AND r.effect = 'allow' AND r.removed_at IS NULL AND r.permission = $1", [perm]);
  assert.equal(rows.length, 1, `r-support now allows ${perm} in the database`);
  await pgc("UPDATE users SET failed_login_count = 0, locked_until = NULL WHERE email = 'owner@main.local'");
  await b.js(`(location.hash = '#/api', true)`);
});

// ---- p8 phone ---------------------------------------------------------------------------------------------------------------------------------
// [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — p4b: filters live in the URL (a change replaces the history entry, F5 keeps it), 50 per page + "Load 50 more", "From" after "To" is said in place,
//   a row opens below with its changes (never in the list), Clear filters
test('G7 evidence list: filters in the URL, F5, Load 50 more, from/to check, open a row, clear', { skip, timeout: TEST_MS }, async () => {
  // [2026-12-30 11:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G7 — count list rows only (the opened record has its own tables)
  const rows = `document.querySelectorAll('.oc-main table.oc-evlist tbody tr').length`;
  const setVal = (name, v) => b.js(`(() => { const el = document.querySelector('.oc-evf [name=${name}]'); const P = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    Object.getOwnPropertyDescriptor(P, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  const apply = () => b.js(`(${btn('.oc-evf', 'Apply')}.click(), true)`);
  await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = '#/logs?tab=evidence', true)`);
  await b.until(`${text('obc.g7.probe')} && ${rows} === 50`, 'first page of 50');
  assert.ok(!(await b.js(text('g7-after-value'))), 'the written value is not in the list');
  await b.js(`(${btn('.oc-main', 'Load 50 more')}.click(), true)`);
  await b.until(`${rows} > 50`, 'the next page appended');
  // a filter replaces the history entry and lives in the URL
  const h0 = await b.js('history.length');
  await setVal('action', 'obc.g7.refused'); await setVal('ok', 'false'); await apply();
  await b.until(`location.hash.includes('ok=false') && ${rows} === 2 && [...document.querySelectorAll('.oc-main table.oc-evlist tbody tr')].every((r) => r.innerText.includes('FORBIDDEN'))`, 'refused only');
  assert.equal(await b.js('history.length'), h0, 'a filter change does not push history');
  assert.ok(await b.js(text('apikey:2')) && !(await b.js(text('apikey:apikey:2'))), 'the actor as written');
  await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav') && ${rows} === 2`, 'F5 keeps the filter');
  assert.equal(await b.js(`document.querySelector('.oc-evf [name=ok]').value`), 'false');
  // "From" after "To" is said in place, nothing is listed
  await setVal('from', '2026-12-31T00:00'); await setVal('to', '2026-12-30T00:00'); await apply();
  await b.until(text('"From" must be before "To".'), 'from/to said in place');
  await setVal('from', ''); await setVal('to', ''); await apply();
  await b.until(`!location.hash.includes('from=') && ${rows} === 2`, 'back to the refused rows');
  // open a row: the URL keeps the filters, the record shows its changes with the hash check
  await b.js(`(document.querySelector('.oc-main a.oc-evopen').click(), true)`);
  await b.until(`/ev=\\d+/.test(location.hash) && location.hash.includes('ok=false') && ${text('g7-after-value')} && ${text('Changes')}`, 'the record opened below the list');
  assert.ok(await b.js(`!!document.querySelector('.oc-main tr.oc-sel')`), 'the opened row is marked');
  // clear filters keeps the opened record, lists everything again
  await b.js(`(${btn('.oc-evf', 'Clear filters')}.click(), true)`);
  await b.until(`!location.hash.includes('ok=') && !location.hash.includes('action=') && /ev=\\d+/.test(location.hash) && ${rows} === 50`, 'filters cleared');
});

// [2026-12-31 12:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 SCHEMA-HOLD-ALLOW — the Migrations screen and the m1–m5 flows run after every other write: from here one app migration is pending (L-307 holds other writes;
//   login and core.migrations.* still pass). M2 is checked for its four states here, and at phone width with the rest.
const M2 = { frame: 'm2 Migrations', hash: '#/migrations', url: '*/api/v1/migrations/plan*', perm: 'devtools:read', ready: `(${text('0001_obc_g7.sql')} || ${text('0099_obc_g7z.sql')})`, // 0001 until the m3 flow applies it, then 0099
    empty: (d) => ({ ...d, pending: [], drafts: [], blocked: false }), emptyText: 'Nothing to change' };
test('m2 setup: one pending app migration, so the plan has a row', { skip }, () => {
  writeFileSync(path.join(migDir, '0001_obc_g7.sql'), 'CREATE TABLE IF NOT EXISTS obc_g7 (id int);\n');
});
p7Tests(M2);

// [2026-12-30 07:13 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — the flows of m1–m5 on the real server (dev profile): typed confirmation + step-up (the server's 403 answered once, then the password goes inline),
//   a stale plan (a file added while the sheet is open), a new collection end to end (draft → files written → promoted → applied), the field errors, production and read-only, Q4 from Schema
const setVal = (sel, v) => b.js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const proto = el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event(el instanceof HTMLSelectElement ? 'change' : 'input', { bubbles: true })); return true; })()`);
const dlg = (s2) => `(document.querySelector('[role=dialog]')?.innerText ?? '').includes(${JSON.stringify(s2)})`;
const openMig = async () => { await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = '#/migrations', true)`); await b.until(text('0001_obc_g7.sql'), 'plan'); };

// [2026-12-30 08:30 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — the m1–m5 tests under the same per-test limit (TEST_MS) as the rest of the file
test('m3 apply pending: typed confirmation; the server asks for the password (step-up) and the same call goes again with confirmPassword; applied', { skip, timeout: TEST_MS }, async () => {
  await openMig();
  await b.js(`(${btn('.oc-main', 'Apply…')}.click(), true)`); await b.until(`!!document.querySelector('[role=dialog] input[name=confirm]')`, 'apply sheet');
  assert.equal(await b.js(`${btn('[role=dialog]', 'Apply apply')}.disabled`), true, 'off until "apply" is typed');
  await setVal('[role=dialog] input[name=confirm]', 'apply');
  const bodies = []; let first = true;
  // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — intercepts follow the route move to /api/v1/migrations/* (#1252)
  const off = await b.intercept('*/api/v1/migrations/apply*', 'Request', (p, api) => { bodies.push(JSON.parse(p.request.postData ?? '{}'));
    if (first) { first = false; return api.fulfill(403, { ok: false, error: { code: 'FORBIDDEN', message: 'Sign in again', requestId: 'req-m3-stepup', details: { reason: 'AUTH_STEP_UP_REQUIRED' } } }); } return api.continue(); });
  try {
    await b.js(`(${btn('[role=dialog]', 'Apply apply')}.click(), true)`);
    await b.until(`!!document.querySelector('[role=dialog] input[name=confirmPassword]') && ${dlg('AUTH_STEP_UP_REQUIRED')}`, 'password asked, with the reason');
    assert.equal(await b.js(`${btn('[role=dialog]', 'Apply apply')}.disabled`), true, 'off until the password is typed');
    await setVal('[role=dialog] input[name=confirmPassword]', owner.password);
    await b.js(`(${btn('[role=dialog]', 'Apply apply')}.click(), true)`);
    await b.until(`${dlg('Applied: 0001_obc_g7.sql.')}`, 'applied');
  } finally { await off(); }
  assert.equal(bodies.length, 2); assert.equal(bodies[0].confirmPassword, undefined); assert.equal(bodies[1].confirmPassword, owner.password);
  assert.match(bodies[1].planHash, /^sha256:[0-9a-f]{64}$/); assert.equal(bodies[1].confirm, 'apply');
  await b.js(`(${btn('[role=dialog]', 'Close')}.click(), true)`); await b.until(`!document.querySelector('[role=dialog]') && ${text('Nothing to change')}`, 'plan empty after apply');
});

test('m3 stale plan: a file added while the sheet is open ⇒ MIGRATION_PLAN_STALE from the real server, nothing applied; Back to plan shows it; apply again', { skip, timeout: TEST_MS }, async () => {
  writeFileSync(path.join(migDir, '0002_obc_g7b.sql'), 'ALTER TABLE obc_g7 ADD COLUMN IF NOT EXISTS b int;\n');
  await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = '#/migrations', true)`); await b.until(text('0002_obc_g7b.sql'), 'plan with 0002');
  await b.js(`(${btn('.oc-main', 'Apply…')}.click(), true)`); await b.until(`!!document.querySelector('[role=dialog] input[name=confirm]')`, 'apply sheet');
  writeFileSync(path.join(migDir, '0003_obc_g7c.sql'), 'ALTER TABLE obc_g7 ADD COLUMN IF NOT EXISTS c int;\n');
  await setVal('[role=dialog] input[name=confirm]', 'apply');
  await b.js(`(${btn('[role=dialog]', 'Apply apply')}.click(), true)`);
  await b.until(`${dlg('The plan changed since you saw it')} && ${dlg('MIGRATION_PLAN_STALE')}`, 'stale, with its code');
  await b.js(`(${btn('[role=dialog]', 'Back to plan')}.click(), true)`);
  await b.until(`!document.querySelector('[role=dialog]') && ${text('0002_obc_g7b.sql')} && ${text('0003_obc_g7c.sql')}`, 'the plan shows both files, nothing applied');
  await b.js(`(${btn('.oc-main', 'Apply…')}.click(), true)`); await b.until(`!!document.querySelector('[role=dialog] input[name=confirm]')`, 'apply sheet');
  await setVal('[role=dialog] input[name=confirm]', 'apply'); await b.js(`(${btn('[role=dialog]', 'Apply apply')}.click(), true)`);
  await b.until(`${dlg('Applied: 0002_obc_g7b.sql, 0003_obc_g7c.sql.')}`, 'applied both');
  await b.js(`(${btn('[role=dialog]', 'Close')}.click(), true)`); await b.until(`!document.querySelector('[role=dialog]')`, 'closed');
});

test('m1 → m3 new collection: field errors under their fields; the draft SQL and the server code; typed table name; files written, promoted, applied', { skip, timeout: TEST_MS }, async () => {
  await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = '#/migrations', true)`); await b.until(text('Nothing to change'), 'empty plan');
  await b.js(`(${btn('.oc-main', 'New collection…')}.click(), true)`); await b.until(`!!document.querySelector('[role=dialog] input[name=key]')`, 'define step');
  await b.js(`(${btn('[role=dialog]', 'Build draft →')}.click(), true)`);
  await b.until(`${dlg('Use module.name: lowercase letters, digits, dash.')} && ${dlg('Lowercase letters, digits and _, starting with a letter.')}`, 'errors under key and field name, nothing sent');
  await setVal('[role=dialog] input[name=key]', 'obc.g7note'); await setVal('[role=dialog] input[name=label]', 'G7 note');
  await setVal('[role=dialog] input[name="f0.name"]', 'title'); await setVal('[role=dialog] input[name="f0.label"]', 'Title');
  await b.js(`(${btn('[role=dialog]', '+ Add field')}.click(), true)`);
  await setVal('[role=dialog] input[name="f1.name"]', 'mood'); await setVal('[role=dialog] select', 'text');
  await b.js(`(() => { const s2 = document.querySelectorAll('[role=dialog] select')[1]; Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value').set.call(s2, 'enum'); s2.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
  await b.until(`!!document.querySelector('[role=dialog] input[name="f1.values"]')`, 'enum asks for values');
  await setVal('[role=dialog] input[name="f1.values"]', 'good, bad');
  await b.until(`(document.querySelector('[role=dialog] pre[data-code=preview]')?.innerText ?? '').includes('"obc_g7note"')`, 'code preview');
  assert.equal(await b.js(`document.querySelector('[role=dialog] input[value=obc_g7note]')?.readOnly`), true, 'the table follows the key');
  await b.js(`(${btn('[role=dialog]', 'Build draft →')}.click(), true)`);
  await b.until(`(document.querySelector('[role=dialog] pre[data-code=sql]')?.innerText ?? '').includes('CREATE TABLE') && !!document.querySelector('[role=dialog] pre[data-code=server]')`, 'plan step: SQL + server code');
  assert.equal(readdirSync(migDir).filter((f) => f.includes('obc_g7note')).length, 0, 'step ① and ② write nothing');
  await b.js(`(${btn('[role=dialog]', 'Continue to apply →')}.click(), true)`); await b.until(`!!document.querySelector('[role=dialog] input[name=confirm]')`, 'apply step');
  assert.equal(await b.js(`${btn('[role=dialog]', 'Apply obc_g7note')}.disabled`), true);
  await setVal('[role=dialog] input[name=confirm]', 'obc_g7note'); await b.js(`(${btn('[role=dialog]', 'Apply obc_g7note')}.click(), true)`);
  await b.until(`${dlg('_draft_obc_g7note.sql.')} && ${dlg('obc_g7note.collection.mjs')}`, 'applied, restart with the written collection file');
  assert.ok(existsSync(path.join(colDir, 'obc_g7note.collection.mjs')), 'the collection file is written (dev)');
  assert.ok(readdirSync(migDir).some((f) => /^\d{4}_draft_obc_g7note\.sql$/.test(f)), 'the draft is promoted to .sql');
  await b.js(`(${btn('[role=dialog]', 'Close')}.click(), true)`); await b.until(`!document.querySelector('[role=dialog]') && ${text('Nothing to change')}`, 'nothing pending');
});

test('m4 production and read-only: Apply becomes the command; without devtools:write New collection and Apply are locked with the reason', { skip, timeout: TEST_MS }, async () => {
  writeFileSync(path.join(migDir, '0099_obc_g7z.sql'), 'ALTER TABLE obc_g7 ADD COLUMN IF NOT EXISTS z int;\n');
  // [2026-12-30 07:35 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-09 m1–m5 — intercepts follow the route move to /api/v1/migrations/* (#1252)
  let off = await b.intercept('*/api/v1/migrations/plan*', 'Response', async (p, api) => { const real = await api.body(); await api.fulfill(200, { ...real, data: { ...real.data, profile: 'production', applyAvailable: false, writeFilesAvailable: false } }); });
  try {
    await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = '#/migrations', true)`); await b.until(`${text('0099_obc_g7z.sql')} && ${text('bizcity migrate apply')}`, 'production: the command');
    assert.equal(await b.js(`!!${btn('.oc-main', 'Apply…')}`), false, 'no Apply button in production');
  } finally { await off(); }
  off = await b.intercept('*/api/v1/auth/me*', 'Response', async (p, api) => { const real = await api.body(); await api.fulfill(200, { ...real, data: { ...real.data, permissions: ['devtools:read', 'documents:read'] } }); });
  try {
    await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav')`, 'console again');
    await b.js(`(location.hash = '#/migrations', true)`);
    await b.until(`${text('0099_obc_g7z.sql')} && [...document.querySelectorAll('.oc-main .bz-locked')].filter((l) => l.innerText.includes('Needs devtools:write.') && l.querySelector('button').disabled).length === 2`, 'both locked with the reason');
  } finally { await off(); await b.cdp('Page.reload'); await b.until(`!!document.querySelector('.oc-nav')`, 'real permissions'); }
});

test('Q4 change fields from Schema: the sheet opens on the collection (key read-only, fields filled); the URL names it; closing returns to Migrations', { skip, timeout: TEST_MS }, async () => {
  await b.js(`(location.hash = '#/c/obc.note/schema', true)`); await b.until(`!!${btn('.oc-main', 'Change fields…')}`, 'schema with Change fields');
  await b.js(`(${btn('.oc-main', 'Change fields…')}.click(), true)`);
  await b.until(`location.hash === '#/migrations?collection=obc.note' && document.querySelector('[role=dialog] input[name=key]')?.value === 'obc.note'`, 'sheet on obc.note');
  assert.equal(await b.js(`document.querySelector('[role=dialog] input[name=key]').readOnly`), true);
  assert.equal(await b.js(`document.querySelector('[role=dialog] input[name="f0.name"]').value`), 'title');
  await b.js(`(${btn('[role=dialog]', 'Cancel')}.click(), true)`); await b.until(`location.hash === '#/migrations' && !document.querySelector('[role=dialog]')`, 'back to Migrations');
});

test('m5 phone: the draft sheet from the bottom; each field a labelled card; inputs and buttons at least 44 px', { skip, timeout: TEST_MS }, async () => {
  try {
    await b.viewport(390, 844, true);
    await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = '#/migrations', true)`); await b.until(text('0099_obc_g7z.sql'), 'plan');
    await b.js(`(${btn('.oc-main', 'New collection…')}.click(), true)`); await b.until(`!!document.querySelector('[role=dialog] input[name=key]')`, 'sheet');
    await new Promise((r) => setTimeout(r, 400));
    const m = await b.js(`(() => { const p = document.querySelector('.bz-panel').getBoundingClientRect(); const td = document.querySelector('[role=dialog] .oc-fields td[data-l]');
      const ins = [...document.querySelectorAll('[role=dialog] .oc-field input, [role=dialog] .oc-fields input:not([type=checkbox]), [role=dialog] .oc-fields select')].map((x) => x.getBoundingClientRect().height);
      const foot = [...document.querySelectorAll('.bz-panel footer .bz-btn')].map((x) => x.getBoundingClientRect().height);
      return { bottom: p.bottom, vh: innerHeight, width: p.width, vw: innerWidth, thead: getComputedStyle(document.querySelector('[role=dialog] .oc-fields thead')).display,
        td: getComputedStyle(td).display, label: getComputedStyle(td, '::before').content, want: td.getAttribute('data-l'), minIn: Math.min(...ins), minFoot: Math.min(...foot) }; })()`);
    assert.ok(Math.abs(m.bottom - m.vh) <= 1 && Math.abs(m.width - m.vw) <= 1, 'bottom sheet, full width');
    assert.deepEqual([m.thead, m.td, m.label], ['none', 'block', `"${m.want}"`], 'fields as labelled cards');
    assert.ok(m.minIn >= 44, `inputs at least 44 px (${m.minIn})`); assert.ok(m.minFoot >= 44, `footer buttons at least 44 px (${m.minFoot})`);
    await b.js(`(${btn('[role=dialog]', 'Cancel')}.click(), true)`); await b.until(`!document.querySelector('[role=dialog]')`, 'closed');
  } finally { await b.viewport(1400, 900); }
});

// [2026-12-31 12:47 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — o6 Source / State from core.module.list: the real answer with the G1 fields filled in (a static and a packed module, one degraded, one not loaded)
test('G1 modules: static vs packed with digest and lock date, degraded, not loaded with the fix', { skip, timeout: TEST_MS }, async () => {
  const sha = 'sha256:' + '9f3c' + '0'.repeat(58) + 'a1';
  const s = { url: '*/api/v1/modules', hash: '#/modules' };
  const off = await open(s, 'Response', async (p, api) => {
    const real = await api.body();
    const mods = real.data.modules.map((m, i) => (i === 0 ? { ...m, source: 'artifact', artifact: { file: `${m.key}-${m.version}.tgz`, sha256: sha, lockedAt: '2026-12-28T10:00:00.000Z' },
      degraded: [{ need: 'mail', mode: 'hide', why: 'no mail port: email notifications off' }] } : { ...m, source: 'static' }));
    await api.fulfill(200, { ...real, data: { ...real.data, modules: mods, notLoaded: [{ key: 'reports', source: 'artifact', version: '0.3.0', sha256: sha, reason: 'folder changed after install' }] } });
  });
  try {
    await b.until(`${text('reports')} && ${text('not loaded')}`, 'not-loaded row');
    assert.ok(await b.js(text('packed')) && await b.js(text('sha256:9f3c…a1')), 'packed with the short digest');
    assert.ok(await b.js(text('degraded')) && await b.js(text('no mail port: email notifications off (mail: hide)')), 'degraded with its reason');
    assert.ok(await b.js(text('folder changed after install')) && await b.js(text('bizcity module install reports-0.3.0.tgz')), 'the reason and how to fix it');
    assert.ok(!(await b.js(text('pending (G1)'))), 'no placeholder left');
    assert.ok(await b.js(`!!document.querySelector('.oc-main tr.oc-notloaded') && !document.querySelector('.oc-main tr.oc-notloaded button')`), 'nothing to switch on a module that did not load');
  } finally { await off(); }
  await b.js(`(location.hash = '#/api', true)`);
});

const layout = `(() => {
  const css = (el, p, pseudo) => getComputedStyle(el, pseudo ?? null)[p];
  const body = document.querySelector('.oc-body');
  const th = document.querySelector('.oc-main .oc-cards thead');
  const td = document.querySelector('.oc-main .oc-cards td[data-l]');
  const btns = [...document.querySelectorAll('.oc-main .bz-btn')].filter((x) => x.offsetParent !== null);
  return { vw: innerWidth, scrollW: document.documentElement.scrollWidth, cols: css(body, 'gridTemplateColumns').trim().split(/\\s+/).length,
    grp: css(document.querySelector('.oc-grp'), 'display'), nav: css(document.querySelector('.oc-nav'), 'display'),
    thead: th ? css(th, 'display') : null, td: td ? css(td, 'display') : null, label: td ? css(td, 'content', '::before') : null, labelWant: td?.getAttribute('data-l') ?? null,
    minBtn: btns.length ? Math.min(...btns.map((x) => x.getBoundingClientRect().height)) : null, btns: btns.length };
})()`;

for (const s of [...SCREENS, M2]) {
  test(`p8 ${s.frame}: phone width collapses as the mockup shows; desktop keeps the table`, { skip, timeout: TEST_MS }, async () => {
    await b.viewport(1400, 900);
    await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = ${JSON.stringify(s.hash)}, true)`); await b.until(s.ready, `${s.frame} desktop`);
    const d = await b.js(layout);
    assert.ok(d.cols >= 2, `desktop: menu beside the page (${d.cols} columns)`);
    if (d.thead !== null) assert.notEqual(d.thead, 'none', 'desktop: the table keeps its head');
    try {
      await b.viewport(390, 844, true);
      await b.js(`(location.hash = '#/api', true)`); await b.js(`(location.hash = ${JSON.stringify(s.hash)}, true)`); await b.until(s.ready, `${s.frame} phone`);
      await b.until(`getComputedStyle(document.querySelector('.oc-body')).gridTemplateColumns.trim().split(/\\s+/).length === 1`, 'one column');
      const m = await b.js(layout);
      assert.ok(m.scrollW <= m.vw, `${s.frame}: no sideways scroll (${m.scrollW} > ${m.vw})`);
      assert.equal(m.cols, 1, 'one column: the menu above the page');
      assert.equal(m.nav, 'flex'); assert.equal(m.grp, 'none', 'menu group titles hidden on a phone');
      if (m.thead !== null) {
        assert.equal(m.thead, 'none', 'tables become cards: no head');
        assert.equal(m.td, 'block', 'each cell on its own line');
        assert.equal(m.label, `"${m.labelWant}"`, 'each cell shows its column label');
      }
      if (m.btns) assert.ok(m.minBtn >= 44, `${s.frame}: buttons at least 44 px high (${m.minBtn})`);
    } finally { await b.viewport(1400, 900); }
  });
}

test('p8 a sheet opens from the bottom at phone width, full width, 44 px footer buttons (Run now)', { skip, timeout: TEST_MS }, async () => {
  try {
    await b.viewport(390, 844, true);
    await b.js(`(location.hash = '#/jobs', true)`); await b.until(text('Daily digest'), 'jobs');
    await b.js(`([...document.querySelectorAll('.oc-main button')].find((x) => x.innerText.includes('Run now') && !x.disabled)?.click(), true)`);
    await b.until(`!!document.querySelector('[role=dialog] input[type=checkbox]')`, 'run sheet');
    await new Promise((r) => setTimeout(r, 400)); // the sheet's entry animation
    const r = await b.js(`(() => { const p = document.querySelector('.bz-panel').getBoundingClientRect(); const f = [...document.querySelectorAll('.bz-panel footer .bz-btn')].map((x) => x.getBoundingClientRect().height);
      return { top: p.top, bottom: p.bottom, width: p.width, vh: innerHeight, vw: innerWidth, foot: Math.min(...f) }; })()`);
    assert.ok(Math.abs(r.bottom - r.vh) <= 1, `sheet sits on the bottom edge (${r.bottom} vs ${r.vh})`);
    assert.ok(r.top > 0, 'from the bottom, not a full page');
    assert.ok(Math.abs(r.width - r.vw) <= 1, `full width (${r.width} vs ${r.vw})`);
    assert.ok(r.foot >= 44, `footer buttons at least 44 px (${r.foot})`);
    await b.js(`([...document.querySelectorAll('[role=dialog] button')].find((x) => x.innerText.trim() === 'Cancel')?.click(), true)`);
    await b.until(`!document.querySelector('[role=dialog]')`, 'sheet closed');
  } finally { await b.viewport(1400, 900); }
});
