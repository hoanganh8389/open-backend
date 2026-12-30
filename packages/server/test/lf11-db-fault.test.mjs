// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:33 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 — M4 one host, fault: the database drops under a running server.
//   Only this test's own throwaway database is touched: before every pg_terminate_backend / ALTER DATABASE the target name is checked
//   against the name csdlMoi created for this process, and anything else is refused. The shared Postgres container is never restarted.
//   What is checked (no timing claim): the process does not exit (no uncaughtException), readiness says "not ready" with the database
//   check while connections are refused, then comes back, a write after recovery works, and data written before the fault is still there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { csdlMoi, tenCsdlRieng, skip } from '../../platform/test/_csdl.mjs';

const LOGIC = 'oc_t_lf11_db_fault';
const url = await csdlMoi(LOGIC);
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const S = await import('../dist/index.js');

const PASSWORD = 'LF11-owner-password-2026!';
const MINE = tenCsdlRieng(LOGIC);
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

/** The database this test may fault: the one csdlMoi made for this process. Anything else is refused. */
function ownDb(name) {
  const fromUrl = new URL(url).pathname.slice(1);
  if (name !== MINE || name !== fromUrl || !name.startsWith(`${LOGIC}_`)) throw new Error(`LF-11 refuses to fault database "${name}" (only "${MINE}")`);
  return name;
}

/** Admin connection to the server's maintenance database (never to the faulted one, so it is not cut by the fault). */
async function admin(fn) {
  const u = new URL(url); u.pathname = '/postgres';
  const c = new pg.Client({ connectionString: u.toString() }); await c.connect();
  try { return await fn(c); } finally { await c.end(); }
}

/** Ends every session on our own database except the admin one; returns how many were ended. */
const terminate = (c, db) => c.query('SELECT count(*)::int AS n FROM (SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()) t', [ownDb(db)])
  .then((r) => r.rows[0].n);

test('LF-11 guard: faulting any database other than this test\'s own is refused', { skip }, () => {
  assert.throws(() => ownDb('postgres'), /refuses/);
  assert.throws(() => ownDb(`${LOGIC}_other`), /refuses/);
  assert.equal(ownDb(MINE), MINE);
});

test('LF-11 fault: the database drops under a running server — no crash, readiness says so and recovers, writes resume, nothing lost', { skip, timeout: 120_000 }, async () => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    await admin((c) => c.query(`SELECT 1 FROM pg_database WHERE datname = $1`, [ownDb(MINE)]));
    const t = new pg.Client({ connectionString: url }); await t.connect();
    try { await t.query("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING"); } finally { await t.end(); }
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });

    const s = await S.createServer({ profile: 'dev', auth: true });
    handles.push(s);
    await s.start({ port: 0, host: '127.0.0.1' });
    const ready = () => s.app.inject({ method: 'GET', url: '/api/v1/system/health/ready' });
    const login = () => s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD } });
    const r0 = await ready();
    assert.equal(r0.statusCode, 200, `ready before the fault: ${r0.body}`);
    const before = await login();
    assert.equal(before.statusCode, 200, before.body); // a write: a refresh session row

    // 1) the sessions drop once (pg_terminate_backend): the pool must replace them
    const ended = await admin((c) => terminate(c, MINE));
    assert.ok(ended >= 1, `the server held at least one session to end (${ended})`);
    let r = null;
    for (let i = 0; i < 20 && r?.statusCode !== 200; i++) { r = await ready(); if (r.statusCode !== 200) await new Promise((x) => setTimeout(x, 250)); }
    assert.equal(r.statusCode, 200, `ready again after the sessions were ended: ${r.body}`);

    // 2) the database refuses new connections for a while: readiness answers 503 with the database check, never hangs or crashes
    await admin(async (c) => { await c.query(`ALTER DATABASE "${ownDb(MINE)}" ALLOW_CONNECTIONS false`); await terminate(c, MINE); });
    try {
      const down = await ready();
      assert.equal(down.statusCode, 503, down.body);
      assert.equal(down.json().error?.details?.checks?.database, 'fail', down.body);
      const w = await login();
      assert.ok(w.statusCode >= 500 && w.statusCode < 600, `a write while the database is gone fails as 5xx, not a hang: ${w.statusCode}`);
    } finally {
      await admin((c) => c.query(`ALTER DATABASE "${ownDb(MINE)}" ALLOW_CONNECTIONS true`));
    }

    // 3) back: ready, writes work, data from before the fault is still there
    r = null;
    for (let i = 0; i < 20 && r?.statusCode !== 200; i++) { r = await ready(); if (r.statusCode !== 200) await new Promise((x) => setTimeout(x, 250)); }
    assert.equal(r.statusCode, 200, `ready again after connections are allowed: ${r.body}`);
    const afterLogin = await login();
    assert.equal(afterLogin.statusCode, 200, afterLogin.body);
    const n = await admin(async () => {
      const c = new pg.Client({ connectionString: url }); await c.connect();
      try { return (await c.query("SELECT count(*)::int AS n FROM users WHERE email = 'owner@main.local'")).rows[0].n; } finally { await c.end(); }
    });
    assert.equal(n, 1, 'the owner written before the fault is still there');
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection during the fault');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
