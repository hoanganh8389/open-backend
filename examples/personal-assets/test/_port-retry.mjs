// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 12:48 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-328 BC-03 — a COPY of startOnFreePort from the core's packages/platform/test/_port-retry.mjs (L-305).
//   Why a copy: this template's tests also run against published cores (tools/app-tren-ban-phat-hanh.mjs, stab-bc03), and cores before the helper existed
//   (≤ v0.9.18) have no such file, so core('platform/test/_port-retry.mjs') failed to load. A relative path to the repo's copy would leave the template
//   folder, which TPL-5 refuses. Keep it compatible with the core's helper: same signature, same [port-retry] line; only node:net.
import { createServer } from 'node:net';

const freePort = () => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

/**
 * Start a process on a free port and retry on a new port when another process took it first (EADDRINUSE before ready).
 * spawnAt(port) ⇒ ChildProcess (stdout / stderr piped). Returns { child, port, out(), done } — done resolves to the exit code.
 */
export async function startOnFreePort(spawnAt, { ready = /READY/, tries = 5, label = 'app', timeoutMs = 60_000 } = {}) {
  for (let k = 1; ; k += 1) {
    const port = await freePort();
    const child = spawnAt(port);
    let out = '';
    child.stdout?.on('data', (b) => { out += b; }); child.stderr?.on('data', (b) => { out += b; });
    const done = new Promise((ok) => child.once('exit', (code) => ok(code)));
    const t0 = Date.now();
    while (!ready.test(out) && child.exitCode === null && child.signalCode === null && Date.now() - t0 < timeoutMs) await new Promise((ok) => setTimeout(ok, 50));
    if (!ready.test(out) && (child.exitCode !== null || child.signalCode !== null) && /EADDRINUSE/.test(out) && k < tries) {
      process.stderr.write(`[port-retry] ${label}: port ${port} taken (EADDRINUSE), retry ${k}/${tries - 1} on a new port\n`);
      continue;
    }
    return { child, port, out: () => out, done };
  }
}
