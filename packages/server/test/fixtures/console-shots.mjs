// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 11:02 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — browser evidence of the BUILT console next to the mockup frames: starts the sample app on a fresh
//   test database, drives headless Edge / Chrome over the DevTools protocol (sign in through the real form, no token in a URL) and writes PNGs.
//   Dev machine only:  TEST_DATABASE_URL=… BROWSER=<msedge or chrome> node packages/server/test/fixtures/console-shots.mjs <out dir>
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { csdlMoi } from '../../../platform/test/_csdl.mjs';

const out = path.resolve(process.argv[2] ?? 'console-shots');
const BROWSER = process.env.BROWSER ?? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
mkdirSync(out, { recursive: true });
// [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — the inspector bar in the shots (csdlMoi sets NODE_ENV=test, where the core leaves it off)
process.env.INSPECTOR = 'dev';
const url = await csdlMoi('oc_t_console_shots');
const F = await import('./console-fixture.mjs');
const who = await F.seedConsoleApp(url);
// [2026-12-29 11:25 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — the shots app mounts the core's ops actions (p2 Jobs / p3 Events), as an app would
// [2026-12-29 12:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — and the notification stream (p3 Live chip), as an app mounts it
const { mountNotificationStreamRoutes } = await import('../../../platform/dist/core/events-stream.js');
// [2026-12-30 12:53 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — and files (p1): one declared upload target on obc.note
const server = await F.consoleServer({ actions: await F.opsActions(), extend: (app) => mountNotificationStreamRoutes(app), files: { uploads: [{ key: 'note', docType: 'obc.note', permission: 'documents:write' }], quotaBytes: 50 * 1024 * 1024 } });
// [2026-12-29 08:46 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 needs real spans: the test env turns the SDK off; spans go only to the in-process inspector (no exporter)
{ const { env } = await import('../../../platform/dist/config/env.js'); env.OTEL_SDK_DISABLED = ''; (await import('../../../platform/dist/core/tracing.js')).initTracing(); }
await server.start({ port: 0, host: '127.0.0.1' });
const origin = `http://127.0.0.1:${server.app.server.address().port}`;
const base = `${origin}/signin/`; // [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — sign-in is the neutral page; the server sends only an admin on to /console/

const profile = mkdtempSync(path.join(tmpdir(), 'oc-shots-'));
const port = 9300 + Math.floor(Math.random() * 500);
const br = spawn(BROWSER, ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ver = null;
for (let i = 0; i < 50 && !ver; i++) { await sleep(200); ver = await fetch(`http://127.0.0.1:${port}/json/version`).then((r) => r.json(), () => null); }
const page = (await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json())).find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
await new Promise((r) => ws.addEventListener('open', r, { once: true }));
let n = 0; const wait = new Map();
const problems = [];
ws.addEventListener('message', (e) => {
  const m = JSON.parse(e.data);
  if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
  if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') problems.push(`${m.params.entry.text} ${m.params.entry.url ?? ''}`);
});
const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++n; wait.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result))); ws.send(JSON.stringify({ id, method, params })); });
const js = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.text + ' ' + (r.exceptionDetails.exception?.description ?? '')); return r.result.value; };
const until = async (expr, what, ms = 15000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await js(expr).catch(() => false)) return; await sleep(150); } throw new Error(`timeout: ${what}\n${problems.slice(-5).join('\n')}\n${await js('document.body.innerText').catch(() => '?')}`.slice(0, 2000)); };
const size = (w, h, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile });
const shot = async (name) => { await sleep(400); const r = await cdp('Page.captureScreenshot', { format: 'png' }); writeFileSync(path.join(out, `${name}.png`), Buffer.from(r.data, 'base64')); console.log(`shot ${name}`); };
const text = (s) => `document.body.innerText.includes(${JSON.stringify(s)})`;
const fill = (sel, v) => js(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const set = Object.getOwnPropertyDescriptor(el.constructor.prototype, 'value').set; set.call(el, ${JSON.stringify(v)}); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
const submit = () => js(`(document.querySelector('form button[type=submit]').click(), true)`);
const goto = async (hash) => { await js(`(location.hash = ${JSON.stringify(hash)}, true)`); };
const signIn = async (p) => {
  await until(`!!document.querySelector('input[name=email]')`, 'sign-in form');
  if (await js(`!!document.querySelector('input[name=tenantCode]')`)) await fill('input[name=tenantCode]', p.tenantCode);
  await fill('input[name=email]', p.email); await fill('input[name=password]', p.password); await submit();
};
const signOut = async () => { await js(`([...document.querySelectorAll('button')].find((b) => /Sign out|Đăng xuất/.test(b.innerText))?.click(), true)`); await until(`!!document.querySelector('input[name=email]')`, 'signed out'); };

try {
  await cdp('Page.enable'); await cdp('Runtime.enable'); await cdp('Log.enable');
  await size(1400, 900);
  await cdp('Page.navigate', { url: base });
  await until(`!!document.querySelector('input[name=email]')`, 'o1 sign-in'); await shot('o1-1-sign-in');
  await signIn(who.fresh); await until(`!!document.querySelector('input[name=currentPassword]')`, 'o1 change password'); await shot('o1-2-change-password');
  await signOut();
  // [2026-12-29 02:34 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — o2 waits for the row counts, o5 for the per-role columns
  await signIn(who.owner); await until(text('Collections') + ` && ${text('obc.note')} && [...document.querySelectorAll('td')].every((t) => t.innerText !== '…')`, 'o2'); await shot('o2-collections');
  await until(`!!document.querySelector('.bz-ins')`, 'inspector bar'); await js(`(document.querySelector('.bz-ins').scrollIntoView(), true)`); await shot('o9-inspector-bar'); await js('(scrollTo(0, 0), true)');
  await goto('#/c/obc.note/records/new'); await until(`!!document.querySelector('[role=dialog]')`, 'o3 sheet'); await shot('o3-records-new');
  await js(`(() => { const el = document.querySelector('[role=dialog] input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(el, 'Weekly stock check'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await js(`([...document.querySelectorAll('[role=dialog] .bz-btn-primary')].pop()?.click(), true)`);
  await sleep(1500);
  await goto('#/c/obc.note/records'); await until(text('Weekly stock check'), 'o3 list'); await shot('o3-records-list');
  await goto('#/c/obc.note/schema'); await until(text('Actions and routes'), 'o4'); await shot('o4-schema');
  await goto('#/c/obc.note/rules'); await until(text('Who may do what') + ` && ${text('One column per role')}`, 'o5'); await shot('o5-rules');
  // [2026-12-29 11:11 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — r1…r5 of the rules editor on obc.ticket (per-operation access): read view, mark, reason, confirm, saved, phone
  const click = (sel, txt) => js(`(() => { const b = [...document.querySelectorAll(${JSON.stringify(sel)})].find((x) => x.innerText.includes(${JSON.stringify(txt)})); b?.click(); return !!b; })()`);
  await goto('#/c/obc.ticket/rules'); await until(text('Edit rules') + ` && ${text('Support agent')}`, 'r1'); await shot('r1-rules-read');
  await click('button', 'Edit rules'); await until(`!!document.querySelector('.oc-cellbtn')`, 'r2 editable cells');
  await js(`([...document.querySelectorAll('.oc-cellbtn')][2]?.click(), true)`); await until(text('1 changes not saved'), 'r2 mark'); await shot('r2-1-rules-marked');
  await click('button', 'Review 1 changes'); await until(`!!document.querySelector('[role=dialog] textarea')`, 'r2 sheet');
  await js(`(() => { const el = document.querySelector('[role=dialog] textarea'); const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set; set.call(el, 'Agents open tickets for walk-in customers'); el.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await shot('r2-2-rules-sheet');
  await click('[role=dialog] button', 'Review 1 changes'); await until(text('people hold this role'), 'r3 confirm'); await shot('r3-1-rules-confirm');
  await click('[role=dialog] button', 'Save 1 changes'); await until(text('Saved:'), 'r3 saved'); await shot('r3-2-rules-saved');
  await goto('#/c/obc.note/rules'); await until(text('No rules to edit here'), 'r4 legacy'); await shot('r4-rules-legacy');
  await size(390, 820, true); await goto('#/c/obc.ticket/rules'); await until(text('Support agent'), 'r5'); await shot('r5-rules-phone'); await size(1400, 900);
  await goto('#/modules'); await until(text('Console sample'), 'o6'); await shot('o6-modules');
  // [2026-12-29 11:25 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p2 Jobs + Run now sheet (button stays off until the box is ticked), p3 Events + Replay sheet, p8 phone
  await goto('#/jobs'); await until(text('Daily digest') + ` && ${text('Export notes')}`, 'p2'); await shot('ops-p2-jobs');
  await click('button', 'Run now'); await until(`!!document.querySelector('[role=dialog] input[type=checkbox]')`, 'p2 sheet');
  if (!(await js(`[...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Run now').disabled`))) throw new Error('p2: Run now must stay off until confirmed');
  await js(`(document.querySelector('[role=dialog] input[type=checkbox]').click(), true)`); await shot('ops-p2-run-sheet');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Run now').click(), true)`);
  await until(`!document.querySelector('[role=dialog]')`, 'p2 ran');
  await goto('#/events'); await until(text('obc.audit-copy') + ` && ${text('Listens to')} && [...document.querySelectorAll('.bz-badge')].some((b) => b.innerText.trim() === 'Live')`, 'p3 + Live'); await shot('ops-p3-events');
  await js(`([...document.querySelectorAll('tr')].find((r) => r.innerText.includes('obc.audit-copy'))?.querySelector('button')?.click(), true)`);
  await until(`!!document.querySelector('[role=dialog] input[type=datetime-local]')`, 'p3 sheet'); await fill('[role=dialog] input[type=datetime-local]', '2026-12-28T09:00');
  await js(`(document.querySelector('[role=dialog] input[type=checkbox]').click(), true)`); await shot('ops-p3-replay-sheet');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Replay').click(), true)`);
  await until(text('deliveries reset'), 'p3 replayed');
  // [2026-12-30 12:53 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — p1 Files: pick the note, upload a real file through the sheet (file input set by DevTools), the list, a signed link, revoke behind the confirmation, phone
  await goto('#/files'); await until(text('Pick a target and a record'), 'p1 pick'); await shot('ops-p1-pick');
  const id = await (async () => { const pg = (await import('node:module')).createRequire(new URL('../../../platform/package.json', import.meta.url))('pg'); const c = new pg.Client({ connectionString: url }); await c.connect(); try { return (await c.query("SELECT id::text AS id FROM obc_note WHERE title = 'Weekly stock check' ORDER BY id LIMIT 1")).rows[0]?.id ?? null; } finally { await c.end(); } })();
  if (!id) throw new Error('p1: no note id on the records page');
  await goto(`#/files?target=note&id=${id}`); await until(text('No file on this record'), 'p1 empty'); await shot('ops-p1-empty');
  const tmpFile = path.join(profile, 'invoice-0012.pdf'); writeFileSync(tmpFile, Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(180 * 1024, 32), Buffer.from('\n%%EOF\n')]));
  await click('button', 'Upload…'); await until(`!!document.querySelector('[role=dialog] input[type=file]')`, 'p1 upload sheet');
  const doc = await cdp('DOM.getDocument'); const inp = await cdp('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '[role=dialog] input[type=file]' });
  await cdp('DOM.setFileInputFiles', { nodeId: inp.nodeId, files: [tmpFile] }); await shot('ops-p1-upload-sheet');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Upload').click(), true)`);
  await until(text('invoice-0012.pdf') + ` && !document.querySelector('[role=dialog]')`, 'p1 uploaded'); await shot('ops-p1-files');
  await click('button', 'Get link…'); await until(`!!document.querySelector('[role=dialog] select')`, 'p1 link sheet');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Get link').click(), true)`); await until(text('Link ready'), 'p1 link'); await shot('ops-p1-link');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Cancel').click(), true)`); await until(`!document.querySelector('[role=dialog]')`, 'p1 link closed');
  await click('button', 'Revoke links…'); await until(`!!document.querySelector('[role=dialog] input[type=checkbox]')`, 'p1 revoke sheet');
  if (!(await js(`[...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Revoke links').disabled`))) throw new Error('p1: Revoke must stay off until confirmed');
  await js(`(document.querySelector('[role=dialog] input[type=checkbox]').click(), true)`); await shot('ops-p1-revoke-confirm');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Revoke links').click(), true)`); await until(`!document.querySelector('[role=dialog]')`, 'p1 revoked');
  await size(390, 820, true); await goto(`#/files?target=note&id=${id}`); await until(text('invoice-0012.pdf'), 'p8 files'); await shot('ops-p8-phone-files'); await size(1400, 900);
  await size(390, 820, true); await goto('#/jobs'); await until(text('Daily digest'), 'p8 jobs'); await shot('ops-p8-phone-jobs'); await size(1400, 900);
  // [2026-12-29 03:23 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p5 a read sent with the session + its curl line; p6 the write confirmation (ticked, not sent)
  await goto('#/playground?q=jobs&op=core.jobs.list'); await until(text('operations in your OpenAPI document') + ` && ${text('core.jobs.list')}`, 'p5');
  await click('button', 'Send'); await until(text('Response') + ` && ${text('ms · request')}`, 'p5 response'); await click('button', 'Copy as curl'); await until(text('$TOKEN"'), 'p5 curl line'); await shot('ops-p5-playground');
  await goto('#/playground?q=obc.note&op=obc.note.create'); await until(text('Body from the request schema'), 'p6 form');
  await click('button', 'Send…'); await until(`!!document.querySelector('[role=dialog] input[type=checkbox]')`, 'p6 sheet');
  await js(`(document.querySelector('[role=dialog] input[type=checkbox]').click(), true)`); await shot('ops-p6-write-confirm');
  await js(`([...document.querySelectorAll('[role=dialog] button')].find((b) => b.innerText.trim() === 'Cancel').click(), true)`);
  // [2026-12-29 03:29 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 — p4 recent requests, one trace with its events and evidence, one evidence record
  await goto('#/logs'); await until(text('Inspector mode') + ` && ${text('POST /api/v1/obc/notes')}`, 'p4'); await shot('ops-p4-logs');
  await js(`([...document.querySelectorAll('td a')].find((a) => a.innerText.includes('POST /api/v1/obc/notes'))?.click(), true)`); await until(text('Download trace pack') + ` && ${text('obc.note.')}`, 'p4 trace'); await shot('ops-p4-trace');
  await js(`([...document.querySelectorAll('td a')].find((a) => a.innerText.startsWith('#'))?.click(), true)`); await until(text('hash') + ` && ${text('Changes')}`, 'p4 evidence'); await shot('ops-p4-evidence');
  await size(390, 820, true); await goto('#/playground?q=jobs&op=core.jobs.list'); await until(text('core.jobs.list'), 'p8 playground'); await shot('ops-p8-phone-playground'); await size(1400, 900);
  await goto('#/c/obc.tag/records'); await until(text('No screen for this collection'), 'o7 no screen'); await shot('o7-1-no-screen');
  await size(390, 820, true); await goto('#/collections'); await until(text('obc.note'), 'o8'); await shot('o8-1-phone-collections');
  await goto('#/c/obc.note/records'); await until(text('Weekly stock check'), 'o8 records'); await shot('o8-2-phone-records');
  await size(1400, 900); await signOut();
  // [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — a non-admin signs in and sees nothing more; /console/ answers the 404 of a server without a console
  await signIn(who.reader); await until(text('nothing else'), 'not shown'); await shot('o7-2-non-admin-signed-in');
  await cdp('Page.navigate', { url: `${origin}/console/` }); await until(`document.body.innerText.includes('NOT_FOUND')`, 'console hidden'); await shot('o7-3-non-admin-console-404');
} finally {
  ws.close(); br.kill(); await server.close().catch(() => {}); await sleep(800); try { rmSync(profile, { recursive: true, force: true }); } catch { /* the browser may still hold the profile */ }
}
