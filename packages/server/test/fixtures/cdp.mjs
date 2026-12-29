// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 01:34 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 p7 p8 — a headless Chromium (Edge / Chrome) driven over the DevTools protocol, for browser tests of the BUILT console:
//   evaluate, wait, viewport, and request interception (hold a request, answer it, or rewrite the real answer). No new dependency: the browser already on the machine
//   (BROWSER, else the usual install paths, else `findBrowser()` returns null and the caller skips with that reason).
import { spawn } from 'node:child_process';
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

/** Start the browser on about:blank; returns helpers bound to its one page. Call `close()` in `after`. */
export async function launch(bin) {
  const profile = mkdtempSync(path.join(tmpdir(), 'oc-cdp-'));
  const port = 9800 + Math.floor(Math.random() * 400);
  const args = ['--headless=new', `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--no-first-run', '--disable-gpu', '--disable-extensions'];
  if (process.getuid?.() === 0) args.push('--no-sandbox'); // a root user in a container has no sandbox
  const br = spawn(bin, [...args, 'about:blank'], { stdio: 'ignore' });
  let page = null;
  for (let i = 0; i < 75 && !page; i++) { await sleep(200); page = await fetch(`http://127.0.0.1:${port}/json/list`).then((r) => r.json(), () => null).then((l) => l?.find((t) => t.type === 'page') ?? null); }
  if (!page) { br.kill(); throw new Error(`browser did not open its DevTools port (${bin})`); }
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
  let n = 0; const wait = new Map(); const problems = []; let onPaused = null;
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data);
    if (m.id && wait.has(m.id)) { wait.get(m.id)(m); wait.delete(m.id); }
    if (m.method === 'Runtime.exceptionThrown') problems.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Fetch.requestPaused') { if (onPaused) onPaused(m.params); else cdp('Fetch.continueRequest', { requestId: m.params.requestId }).catch(() => {}); }
  });
  const cdp = (method, params = {}) => new Promise((res, rej) => { const id = ++n; wait.set(id, (m) => (m.error ? rej(new Error(`${method}: ${m.error.message}`)) : res(m.result))); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expr) => { const r = await cdp('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(`${r.exceptionDetails.text} ${r.exceptionDetails.exception?.description ?? ''}`); return r.result.value; };
  const until = async (expr, what, ms = 15000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) { if (typeof expr === 'function' ? expr() : await js(expr).catch(() => false)) return; await sleep(100); }
    throw new Error(`timeout: ${what}\n${problems.slice(-3).join('\n')}\n${await js('document.body.innerText').catch(() => '?')}`.slice(0, 1500));
  };
  await cdp('Page.enable'); await cdp('Runtime.enable');
  return {
    cdp, js, until, problems,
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
      return async () => { await cdp('Fetch.disable'); onPaused = null; };
    },
    async close() { try { ws.close(); } catch { /* gone */ } br.kill(); await sleep(500); try { rmSync(profile, { recursive: true, force: true }); } catch { /* the browser may still hold it */ } },
  };
}
