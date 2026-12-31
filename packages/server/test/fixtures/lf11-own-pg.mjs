// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:43 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 4 — one helper for the LF-11 tests that need their OWN PostgreSQL server
//   (restart, crash). It makes one throwaway container per test process: unique name <prefix>-p<pid>-<hex>, a label, a free 127.0.0.1 port.
//   Every docker action on it goes through ownCt(), which accepts only that name; the shared test server and every other container are
//   never touched. The container is removed in after() and on process exit, also when the test fails.
//   No Docker server, or no local image (the helper never pulls) ⇒ skip holds the reason, and the caller marks its test SKIP, never PASS.
import { after } from 'node:test';
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createRequire } from 'node:module';
import net from 'node:net';

export const IMAGE = 'postgres:16-alpine';
const pg = createRequire(new URL('../../../platform/package.json', import.meta.url))('pg');
export const docker = (args) => spawnSync('docker', args, { encoding: 'utf8', timeout: 180_000 });
export const sleep = (ms) => new Promise((x) => setTimeout(x, ms));

/** Plans one own container for this process. Nothing is started yet; call start() when skip is false. */
// [2026-12-31 02:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 — tmpfs: PGDATA on a size-limited tmpfs (disk-full test; the host disk can never fill). Needs a Linux engine, else skip.
// [2026-12-31 10:20 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-390 — pgArgs: tham số dòng lệnh cho postgres (chỉ -c tên=giá trị), vd max_prepared_transactions cho ca 2PC
export function ownPg({ prefix, label, tmpfs, pgArgs = [] }) {
  for (const a of pgArgs) if (a !== "-c" && !/^[a-z_]+=[A-Za-z0-9_]+$/.test(a)) throw new Error(`bad postgres arg "${a}" (only -c name=value)`);
  if (tmpfs !== undefined && !/^\d+m$/.test(tmpfs)) throw new Error(`bad tmpfs size "${tmpfs}" (e.g. 96m)`);
  // [2026-12-31 10:16 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-390 — sync-pull.test.mjs (platform) dùng chung helper với tiền tố oc-t-syncpull
  if (!/^oc-(lf11|t)-[a-z]+$/.test(prefix)) throw new Error(`bad prefix "${prefix}"`);
  const NAME = `${prefix}-p${process.pid}-${randomBytes(3).toString('hex')}`;
  const shape = new RegExp(`^${prefix}-p\\d+-[0-9a-f]{6}$`);
  const ownCt = (name) => {
    if (name !== NAME || !shape.test(name)) throw new Error(`LF-11 refuses to act on container "${name}" (only "${NAME}")`);
    return name;
  };
  let skip = false;
  const ver = docker(['version', '--format', '{{.Server.Version}}']);
  if (ver.error || ver.status !== 0) skip = `no Docker server here (docker version: ${ver.error?.code ?? `exit ${ver.status}`}) — this test needs its own PostgreSQL container`;
  else if (tmpfs && docker(['info', '--format', '{{.OSType}}']).stdout.trim() !== 'linux') skip = `the Docker engine is not Linux, so no tmpfs mount for PGDATA (${docker(['info', '--format', '{{.OSType}}']).stdout.trim() || 'unknown'})`;
  else if (docker(['image', 'inspect', IMAGE]).status !== 0) skip = `image ${IMAGE} is not on this machine (the test does not pull it): docker pull ${IMAGE}`;

  let created = false;
  const removeOwn = () => { if (created) { docker(['rm', '-f', ownCt(NAME)]); created = false; } };
  process.on('exit', removeOwn);
  after(removeOwn);

  const self = {
    NAME, ownCt, skip, adminUrl: undefined,
    /** Waits until the server accepts TCP connections and answers a query. */
    async waitAccepting(ms = 90_000) {
      const end = Date.now() + ms; let last;
      while (Date.now() < end) {
        const c = new pg.Client({ connectionString: self.adminUrl, connectionTimeoutMillis: 2000 });
        c.on('error', () => {});
        try { await c.connect(); await c.query('SELECT 1'); return; } catch (e) { last = e; } finally { await c.end().catch(() => {}); }
        await sleep(500);
      }
      throw new Error(`the test's PostgreSQL did not accept connections: ${last?.message}`);
    },
    /** Starts the container and points this process's TEST_DATABASE_URL at it (the shared server is not used by this process). */
    async start() {
      const srv = net.createServer();
      await new Promise((res, rej) => srv.listen(0, '127.0.0.1', res).on('error', rej));
      const { port } = srv.address();
      await new Promise((res) => srv.close(res));
      const pw = randomBytes(12).toString('hex');
      const run = docker(['run', '-d', '--name', NAME, '--label', `${label}=1`, '--shm-size=256m', '-e', 'POSTGRES_USER=octest', '-e', `POSTGRES_PASSWORD=${pw}`,
        '-p', `127.0.0.1:${port}:5432`, ...(tmpfs ? ['--tmpfs', `/var/lib/postgresql/data:rw,size=${tmpfs}`] : []), IMAGE, ...(pgArgs.length ? ['postgres', ...pgArgs] : [])]);
      if (run.status !== 0) throw new Error(`docker run failed: ${run.stderr}`);
      created = true;
      self.adminUrl = `postgres://octest:${pw}@127.0.0.1:${port}/postgres`;
      await self.waitAccepting();
      process.env.TEST_DATABASE_URL = self.adminUrl;
    },
    /** Runs one docker command on the own container only (e.g. ['stop', '-t', '30'] ⇒ docker stop -t 30 <name>). */
    act(args) { return docker([...args, ownCt(NAME)]); },
    // [2026-12-31 02:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 — runs a command inside the own container (e.g. df on PGDATA)
    execIn(cmd) { return docker(['exec', ownCt(NAME), ...cmd]); },
    removeOwn,
  };
  return self;
}
