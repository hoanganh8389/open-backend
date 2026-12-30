// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 — M4 one host, fault: the database disk is full.
//   Only on the test's own PostgreSQL container (fixtures/lf11-own-pg.mjs), with PGDATA on a size-limited tmpfs, so the host disk can
//   never fill. The test fills it with an UNLOGGED table (no WAL: filling WAL would make PostgreSQL PANIC, a different fault) until
//   PostgreSQL refuses to extend a file (SQLSTATE 53100). No Docker / no Linux engine / no local image ⇒ SKIP with the reason, never PASS.
//   Checked: the app does not crash; each refused write answers quickly with 503 NOT_READY, details.reason DB_DISK_FULL and a remedy (not a
//   bare 500); reads keep working; readiness stays 200 (it checks the database answers, not free space: documented); after the space is
//   freed, writes resume, and everything committed before and during the fill is still there.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { ownPg } from './fixtures/lf11-own-pg.mjs';

const LOGIC = 'oc_t_lf11_disk_full';
const PASSWORD = 'LF11-owner-password-2026!';
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
const own = ownPg({ prefix: 'oc-lf11-pgd', label: 'oc.lf11-disk-full', tmpfs: '160m' });
const { NAME, ownCt, skip } = own;

let url, S;
if (!skip) {
  await own.start();
  const C = await import('../../platform/test/_csdl.mjs');
  url = await C.csdlMoi(LOGIC);
  S = await import('../dist/index.js');
}
const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });

async function q(sql, params) {
  const c = new pg.Client({ connectionString: url }); c.on('error', () => {}); await c.connect();
  try { return (await c.query(sql, params)).rows; } finally { await c.end().catch(() => {}); }
}
const freeKb = () => Number(own.execIn(['sh', '-c', 'df -k /var/lib/postgresql/data | tail -1']).stdout.trim().split(/\s+/)[3]);

test('LF-11 disk-full guard: the test acts only on the container it created', () => {
  assert.throws(() => ownCt('ob-baseline-pg'), /refuses/);
  assert.throws(() => ownCt(`${NAME}x`), /refuses/);
  assert.equal(ownCt(NAME), NAME);
});

// [2026-12-31 03:00 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 5 — L-317 without Docker: the trace code and the reason catalog agree with core/http.ts
test('L-317: SQLSTATE 53100 maps to NOT_READY for traces, and DB_DISK_FULL is a catalogued reason (no Docker needed)', async () => {
  const E = await import('../../platform/dist/core/errors.js');
  const C = await import('../../contracts/dist/index.js');
  assert.equal(E.errorCodeOf(Object.assign(new Error('could not extend file: No space left on device'), { code: '53100' })), 'NOT_READY');
  assert.equal(C.ERROR_CATALOG.NOT_READY.http, 503);
  assert.match(C.ERROR_REASONS.DB_DISK_FULL, /53100/);
});

test('LF-11 disk full: writes are refused fast with 503 DB_DISK_FULL, reads and readiness keep working, no crash; space freed ⇒ writes resume, nothing committed lost', { skip, timeout: 300_000 }, async (t) => {
  const crashes = [];
  const onCrash = (e) => crashes.push(String(e?.message ?? e));
  process.on('uncaughtException', onCrash);
  process.on('unhandledRejection', onCrash);
  try {
    const mount = own.execIn(['sh', '-c', 'grep " /var/lib/postgresql/data " /proc/mounts']).stdout;
    assert.match(mount, /^tmpfs /, `PGDATA is a tmpfs inside the test's container: ${mount.trim()}`);
    await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
    await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
    await q('CREATE TABLE lf11_probe (id bigserial PRIMARY KEY, n int NOT NULL)');
    await q('INSERT INTO lf11_probe (n) SELECT g FROM generate_series(1, 500) g');

    const s = await S.createServer({ profile: 'dev', auth: true });
    handles.push(s);
    await s.start({ port: 0, host: '127.0.0.1' });
    const ready = () => s.app.inject({ method: 'GET', url: '/api/v1/system/health/ready' });
    const login = () => s.app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, refreshTransport: 'body' } });
    const first = await login();
    assert.equal(first.statusCode, 200, first.body);
    const auth = { authorization: `Bearer ${first.json().data.accessToken}` };

    // WAL: start a fresh segment now, so the writes below never need a new WAL file while the disk is full (that would be a PANIC)
    await q('SELECT pg_switch_wal()'); await q('CHECKPOINT');
    const freeBefore = freeKb();

    // fill: unlogged rows of incompressible bytes until PostgreSQL refuses to extend the file
    await q('CREATE UNLOGGED TABLE lf11_fill (b bytea NOT NULL)');
    let fillErr = null;
    for (let i = 0; i < 400 && !fillErr; i++) {
      try { await q("INSERT INTO lf11_fill SELECT decode(string_agg(md5(random()::text || g::text || x::text), ''), 'hex') FROM generate_series(1, 20) g, generate_series(1, 2000) x GROUP BY g"); } catch (e) { fillErr = e; }
    }
    assert.ok(fillErr, 'the fill reached the end of the tmpfs');
    assert.equal(fillErr.code, '53100', `PostgreSQL refused with disk_full: ${fillErr.code} ${fillErr.message}`);

    // app writes on a full disk: sign-ins until one is refused (the sessions table needs a new page at some point)
    let acked = 0; let refused = null; let refusedMs = 0;
    for (let i = 0; i < 400 && !refused; i++) {
      const t0 = Date.now(); const r = await login(); const ms = Date.now() - t0;
      if (r.statusCode === 200) acked++; else { refused = r; refusedMs = ms; }
    }
    assert.ok(refused, `a write was refused on the full disk (${acked} sign-ins still fitted)`);
    assert.equal(refused.statusCode, 503, `a refused write is 503, not a bare 500: ${refused.body}`);
    const e = refused.json().error;
    assert.equal(e.code, 'NOT_READY', refused.body);
    assert.equal(e.details?.reason, 'DB_DISK_FULL', refused.body);
    assert.match(String(e.details?.remedy ?? ''), /disk|space/i, 'the answer says what to do');
    assert.ok(e.requestId, 'request id');
    assert.ok(refusedMs < 5000, `the refused write answered in ${refusedMs} ms (no hang)`);
    const again = await login();
    assert.equal(again.statusCode, 503, 'still refused while the disk is full (the same clear answer)');

    // reads and readiness while full
    const me = await s.app.inject({ method: 'GET', url: '/api/v1/auth/me', headers: auth });
    assert.equal(me.statusCode, 200, `a read works on a full disk: ${me.body}`);
    const rd = await ready();
    assert.equal(rd.statusCode, 200, `readiness answers 200 on a full disk (it checks the database answers, not free space): ${rd.body}`);
    const sessionsFull = (await q('SELECT count(*)::int AS n FROM user_sessions'))[0].n;

    // free the space: writes resume, nothing committed lost
    await q('DROP TABLE lf11_fill');
    const freeAfter = freeKb();
    const back = await login();
    assert.equal(back.statusCode, 200, `writes resume once space is freed: ${back.body}`);
    assert.equal(sessionsFull, 1 + acked, `every sign-in answered 200 left its session, refused ones left none (${sessionsFull} = 1 + ${acked})`);
    assert.equal((await q('SELECT count(*)::int AS n FROM user_sessions'))[0].n, sessionsFull + 1);
    assert.deepEqual((await q('SELECT count(*)::int AS n, sum(n)::int AS s FROM lf11_probe'))[0], { n: 500, s: 125250 }, 'rows committed before the fill are intact');
    assert.equal((await ready()).statusCode, 200);
    t.diagnostic(`tmpfs free before fill ${freeBefore} kB, after freeing ${freeAfter} kB; ${acked} sign-ins fitted before the refusal; refused in ${refusedMs} ms`);
    assert.deepEqual(crashes, [], 'no uncaughtException / unhandledRejection');
  } finally {
    process.off('uncaughtException', onCrash);
    process.off('unhandledRejection', onCrash);
  }
});
