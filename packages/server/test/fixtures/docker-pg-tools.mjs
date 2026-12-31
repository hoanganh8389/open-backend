// [2026-12-11 10:38 PM Johnny Chu - Chu Hoàng Anh] S046-8 lát 3c-1 — InstancePgTools chạy pg_dump / pg_restore TRONG container máy thử (TEST_PG_CONTAINER):
//   máy chạy test không cần cài công cụ PostgreSQL. Cùng cách với fixtures/at32-op.mjs. Dùng làm `toolsModule` của verifyBackup.
import { spawnSync } from 'node:child_process';

const CT = process.env.TEST_PG_CONTAINER || 'oc-test-pg';
const docker = (...a) => spawnSync('docker', a, { encoding: 'utf8', maxBuffer: 64 << 20 });
const chay = (r, what) => { if (r.status !== 0) throw new Error(`${what} (mã ${r.status}): ${(r.stderr || r.stdout || '').trim().slice(0, 300)}`); };
const inCt = (conn) => {
  const u = new URL(conn);
  return { db: decodeURIComponent(u.pathname.slice(1)), env: ['-e', `PGPASSWORD=${decodeURIComponent(u.password)}`], args: ['--host=127.0.0.1', '--port=5432', `--username=${decodeURIComponent(u.username)}`] };
};
const tmp = () => `/tmp/oc_3c1_${process.pid}_${Date.now()}.dump`;

export default {
  // [2026-12-13 01:38 AM Johnny Chu - Chu Hoàng Anh] UAR-06a-SNAPSHOT — như localInstancePgTools: có dumpAt để xuất đúng ảnh chụp
  async dumpAt(conn, file, snapshot) { await this.dump(conn, file, snapshot); },
  async dump(conn, file, snapshot) {
    const c = inCt(conn); const t = tmp();
    // [2026-12-31 05:53 PM Johnny Chu - Chu Hoàng Anh] OB-L3 BACKUP-C (L-333) — as localInstancePgTools: row security on, tenant scope 'all' (FORCE RLS tables)
    // TEST_DUMP_NO_SCOPE=1: an old / custom tool set that turns row security on but forgets the scope (the silent-loss case the export must catch)
    const scope = process.env.TEST_DUMP_NO_SCOPE === '1' ? [] : ['-e', 'PGOPTIONS=-c bizcity.tenant_scope=all'];
    try { chay(docker('exec', ...c.env, ...scope, CT, 'pg_dump', '--format=custom', '--enable-row-security', `--file=${t}`, ...(snapshot ? [`--snapshot=${snapshot}`] : []), ...c.args, c.db), 'pg_dump'); chay(docker('cp', `${CT}:${t}`, file), 'docker cp ra'); }
    finally { docker('exec', CT, 'rm', '-f', t); }
  },
  // [2026-12-31 06:04 PM Johnny Chu - Chu Hoàng Anh] OB-L3 BACKUP-C (L-333) — like localInstancePgTools: rows per table inside the dump (pg_restore --data-only)
  async dumpRows(file) {
    const t = tmp();
    chay(docker('cp', file, `${CT}:${t}`), 'docker cp vào');
    try {
      const r = docker('exec', CT, 'pg_restore', '--data-only', '--file=-', t); chay(r, 'pg_restore --data-only');
      const out = {}; let cur = null;
      const unq = (x) => (x.startsWith('"') ? x.slice(1, -1).replace(/""/g, '"') : x);
      for (const l of r.stdout.split('\n')) {
        if (cur !== null) { if (l === '\\.') cur = null; else out[cur] += 1; continue; }
        const m = /^COPY ("(?:[^"]|"")*"|[^\s."]+)\.("(?:[^"]|"")*"|[^\s"(]+) /.exec(l);
        if (m) { cur = `${unq(m[1])}.${unq(m[2])}`; out[cur] ??= 0; }
      }
      return out;
    } finally { docker('exec', CT, 'rm', '-f', t); }
  },
  // [2026-12-29 11:46 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2-J — like localInstancePgTools: `jobs` > 1 ⇒ pg_restore --jobs; `lastRestoreArgs` lets a test see what ran
  async restore(conn, file, opts) {
    const c = inCt(conn); const t = tmp();
    chay(docker('cp', file, `${CT}:${t}`), 'docker cp vào');
    const args = ['--exit-on-error', '--no-owner', '--no-acl', ...(opts?.jobs > 1 ? [`--jobs=${opts.jobs}`] : []), `--dbname=${c.db}`];
    this.lastRestoreArgs = args;
    try { chay(docker('exec', ...c.env, CT, 'pg_restore', ...args, ...c.args, t), 'pg_restore'); }
    finally { docker('exec', CT, 'rm', '-f', t); }
  },
};
