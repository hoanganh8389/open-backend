// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 01:34 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 p7 p8 — a headless Chromium (Edge / Chrome) driven over the DevTools protocol, for browser tests of the BUILT console:
//   evaluate, wait, viewport, and request interception (hold a request, answer it, or rewrite the real answer). No new dependency: the browser already on the machine
//   (BROWSER, else the usual install paths, else `findBrowser()` returns null and the caller skips with that reason).
// [2026-12-30 08:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-HANG — nothing here waits without a limit: every CDP call has a deadline (`callMs`) and fails when the socket closes; `until` stops at its own
//   deadline even while a call is stuck; the DevTools port and socket must open in time; `close()` kills the browser's WHOLE process tree (taskkill /T on Windows, the
//   process group elsewhere) and waits for it. Every launched browser is also killed when the test process exits, and `guardFile(ms)` ends a test file that runs past
//   its limit (kills the browsers, exit 1) — one stuck wait can no longer hold a full-suite run for hours with msedge left behind.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const CANDIDATES = [
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Google/Chrome/Application/chrome.exe', '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser',
  '/usr/bin/microsoft-edge', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
];
/** Path of a Chromium browser, or null. `BROWSER` wins when set. */
export function findBrowser() {
  if (process.env.BROWSER) return existsSync(process.env.BROWSER) ? process.env.BROWSER : null;
  return CANDIDATES.find((p) => existsSync(p)) ?? null;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const WIN = process.platform === 'win32';
const gone = (br) => br.exitCode !== null || br.signalCode !== null;

/** Kill a browser and every process it started, synchronously (so it also works inside an `exit` handler). */
function killTree(br) {
  if (!br?.pid) return;
  try {
    if (WIN) spawnSync('taskkill', ['/PID', String(br.pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true, timeout: 10000 });
    else process.kill(-br.pid, 'SIGKILL'); // spawned detached ⇒ the browser leads its own process group
  } catch { /* already gone */ }
  try { if (!gone(br)) br.kill('SIGKILL'); } catch { /* already gone */ }
}

const LIVE = new Set();
let exitHook = false;
function track(br) {
  LIVE.add(br);
  br.once('exit', () => LIVE.delete(br));
  if (!exitHook) { exitHook = true; process.once('exit', () => { for (const x of LIVE) killTree(x); }); }
}

/**
 * End this test file if it is still running after `ms`: say so on stderr, kill every browser it launched, exit 1. The timer is unref'd, so a file that ends in time
 * is not held open. The last line under the per-call and per-test limits.
 */
export function guardFile(ms, name = 'browser test file') {
  const t = setTimeout(() => {
    process.stderr.write(`\n${name}: still running after ${ms} ms — killing ${LIVE.size} browser(s) and failing the file\n`);
    for (const x of LIVE) killTree(x);
    process.exit(1);
  }, ms);
  t.unref();
  return () => clearTimeout(t);
}

/**
 * Start the browser on about:blank; returns helpers bound to its one page. Call `close()` in `after` (it also runs on process exit).
 * opts.callMs — deadline of one CDP call (default 20 s).
 */
export async function launch(bin, opts = {}) {
  const callMs = opts.callMs ?? 20000;
  const profile = mkdtempSync(path.join(tmpdir(), 'oc-cdp-'));
  const port = 9800 + Math.floor(Math.random() * 400);
  const args = ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', '--disable-extensions'];
  if (process.getuid?.() === 0) args.push('--no-sandbox'); // a root user in a container has no sandbox
  const br = spawn(bin, [...args, 'about:blank'], { stdio: 'ignore', detached: !WIN, windowsHide: true });
  track(br);
  let ws = null; let closed = false;
  const wait = new Map();
  const close = async () => {
    if (closed) return;
    closed = true;
    try { ws?.close(); } catch { /* gone */ }
    for (const [, f] of wait) f({ error: { message: 'browser closed' } });
    wait.clear();
    killTree(br);
    for (let i = 0; i < 50 && !gone(br); i++) await sleep(100);
    await sleep(300);
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* a dying child may still hold it */ }
  };
  try {
    let page = null;
    for (let i = 0; i < 75 && !page && !gone(br); i++) {
      await sleep(200);
      page = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) })
        .then((r) => r.json()).then((l) => l?.find((t) => t.type === 'page') ?? null).catch(() => null);
    }
    if (!page) throw new Error(`browser did not open its DevTools port (${bin})`);
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r, j) => {
      const t = setTimeout(() => j(new Error('DevTools socket did not open in 10 s')), 10000);
      ws.addEventListener('open', () => { clearTimeout(t); r(); }, { once: true });
      ws.addEventListener('error', () => { clearTimeout(t); j(new Error('DevTools socket error')); }, { once: true });
    });
  } catch (e) { await close(); throw e; }
  let n = 0; const problems = []; let onPaused = null;
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && wait.has(m.id)) { const f = wait.get(m.id); wait.delete(m.id); f(m); }
    if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Fetch.requestPaused') { if (onPaused) onPaused(m.params); else cdp('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {}); }
  });
  ws.addEventListener('close', () => { for (const [, f] of wait) f({ error: { message: 'DevTools socket closed' } }); wait.clear(); });
  const cdp = (method, params = {}, ms = callMs) => new Promise((res, rej) => {
    if (closed || ws.readyState !== WebSocket.OPEN) { rej(new Error(`${method}: the browser is closed`)); return; }
    const id = ++n;
    const t = setTimeout(() => { wait.delete(id); rej(new Error(`${method}: no answer from the browser in ${ms} ms`)); }, ms);
    const settle = (m) => { clearTimeout(t); if (m.error) rej(new Error(`${method}: ${m.error.message}`)); else res(m.result); };
    wait.set(id, settle);
    ws.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expr, ms = callMs) => {
    const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true, timeout: ms }, ms + 1000);
    if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}`);
    return r.result.value;
  };
  const until = async (expr, what, ms = 15000) => {
    const t0 = Date.now();
    let last = '';
    while (Date.now() - t0 < ms) {
      const left = Math.max(500, ms - (Date.now() - t0));
      const ok = typeof expr === 'function' ? expr() : await js(expr, Math.min(callMs, left)).catch((e) => { last = e.message; return false; });
      if (ok) return;
      await sleep(100);
    }
    const body = await js('document.body.innerText', 3000).catch(() => '?');
    throw new Error(`timeout: ${what}${last ? `\nlast error: ${last}` : ''}\n${problems.slice(-3).join('\n')}\n${body}`.slice(0, 1500));
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  return {
    cdp, js, until, problems, pid: br.pid, profile,
    navigate: (url) => cdp('Page.navigate', { url }),
    viewport: (width, height, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile }),
    /**
     * Pause the requests matching `urlPattern` (CDP glob) at `stage` ('Request' | 'Response') and give each to `handler(params, api)`;
     * api: continue(), fulfill(status, json), body() (the real answer, Response stage). Returns `off()`.
     */
    async intercept(urlPattern, stage, handler) {
      const api = (p) => ({
        continue: () => cdp('Fetch.continueRequest', { requestId: p.requestId }).catch(() => {}),
        fulfill: (status, json) => cdp('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: status, responseHeaders: [{ name: 'content-type', value: 'application/json; charset=utf-8' }],
          body: Buffer.from(JSON.stringify(json)).toString('base64') }).catch(() => {}),
        body: async () => { const b = await cdp('Fetch.getResponseBody', { requestId: p.requestId }); return JSON.parse(b.base64Encoded ? Buffer.from(b.body, 'base64').toString('utf8') : b.body); },
      });
      onPaused = (p) => { Promise.resolve(handler(p, api(p))).catch(() => api(p).continue()); };
      await cdp('Fetch.enable', { patterns: [{ urlPattern, requestStage: stage }] });
      return async () => { onPaused = null; await cdp('Fetch.disable').catch(() => {}); };
    },
    close,
  };
}
