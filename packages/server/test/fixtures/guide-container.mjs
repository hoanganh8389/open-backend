// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2027-01-01 01:06 AM Johnny Chu - Chu Hoàng Anh] OB-L2 L-392 — runs a README guide script in a clean container the way a user's install does:
//   the app is COPIED into the container (docker create + docker cp), not bind-mounted. A bind mount from the Windows host puts node_modules on the
//   host filesystem, which no user install does, and it made `npm install` + `setup` take ~20 minutes on the test machine (the 30-minute cap ran out).
//   On a timeout the container is stopped FIRST, then its log is read, then it is removed — the caller removes its temp dir only after this returns, so a
//   timeout no longer deletes the app under a container that still runs (the old run ended in a misleading ERR_MODULE_NOT_FOUND) and the log shows
//   where the guide really stopped. Every docker action names only this run's container.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';

const docker = (args, timeout = 120_000) => spawnSync('docker', args, { encoding: 'utf8', timeout });

/**
 * Run `bash <script>` from `app` (copied to /app) in a fresh `image` container. Returns { status, out, timedOut, name }:
 * out is stdout + stderr, or the container log when the run timed out. The container is removed before this returns (containerExists(name) ⇒ false).
 */
export function runGuideContainer({ app, script = '/app/guide.sh', image, timeoutMs, extra = [] }) {
  const name = `oc-guide-${process.pid}-${randomBytes(3).toString('hex')}`;
  const own = (n) => { if (n !== name) throw new Error(`refusing to act on container ${n}`); return n; };
  const made = docker(['create', '--name', name, ...extra, image, 'bash', script]);
  if (made.status !== 0) return { status: null, out: `docker create failed: ${made.stderr}`, timedOut: false, name };
  try {
    const cp = docker(['cp', `${app}${app.endsWith('/') ? '' : '/'}.`, `${own(name)}:/app`], 600_000);
    if (cp.status !== 0) return { status: null, out: `docker cp failed: ${cp.stderr}`, timedOut: false, name };
    const r = docker(['start', '-a', own(name)], timeoutMs);
    const timedOut = r.error?.code === 'ETIMEDOUT' || (r.status === null && r.signal !== null);
    if (!timedOut) return { status: r.status, out: `${r.stdout}\n${r.stderr}`, timedOut, name };
    docker(['stop', '-t', '5', own(name)]);
    const logs = docker(['logs', '-t', own(name)]);
    return { status: null, out: `${logs.stdout}\n${logs.stderr}`, timedOut, name };
  } finally {
    docker(['rm', '-f', own(name)]);
  }
}

/** True when the named container still exists. */
export const containerExists = (name) => docker(['ps', '-aq', '--filter', `name=^${name}$`]).stdout.trim() !== '';
