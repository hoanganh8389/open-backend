// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 03:25 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 6 — M4 one host, security: the app behind a TLS-terminating reverse proxy.
//   The proxy is in-process (node:https) with a throwaway self-signed certificate made by openssl in a temp folder; it forwards to the app
//   on 127.0.0.1, appends the client address to X-Forwarded-For and sets X-Forwarded-Proto: https, like nginx / Caddy. The app is
//   createServer with the template's options (openapi, auth, console) and the proxy listed the way the template passes it
//   (BIZCITY_TRUSTED_PROXIES). Clients use distinct loopback addresses in distinct /24s (127.0.5.5, …), so the masked session prefix
//   (a.b.c.*) tells them apart from the proxy (127.0.0.1). No load: a handful of requests. No openssl / no test database ⇒ SKIP.
//   Checked: cookies over HTTPS are Secure + HttpOnly + SameSite=Strict (refresh and console pass); X-Forwarded-For counts only from the
//   listed proxy (a client sending it straight to the app, or through the proxy, cannot pick its address); the session record and the
//   IP rate limit see the real client; the core never reads X-Forwarded-Proto / -Host or the request scheme.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, statSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { csdlMoi, skip as noDb } from '../../platform/test/_csdl.mjs';

const LOGIC = 'oc_t_lf11_tls_proxy';
const PASSWORD = 'LF11-owner-password-2026!';
const A = '127.0.5.5', B = '127.0.6.6', C = '127.0.8.8', D = '127.0.9.9', E = '127.0.10.10', SPOOF = '127.0.7.7';
const ossl = spawnSync('openssl', ['version'], { encoding: 'utf8' });
const skip = noDb || ((ossl.error || ossl.status !== 0) && `no openssl here (${ossl.error?.code ?? `exit ${ossl.status}`}) — the test makes its own self-signed certificate`);

const url = await csdlMoi(LOGIC);
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');
// the template passes the proxy list to the app as BIZCITY_TRUSTED_PROXIES (compose.yaml); createServer reads it when trustedProxies is not given
process.env.BIZCITY_TRUSTED_PROXIES = '127.0.0.1';
const S = await import('../dist/index.js');

const closers = [];
after(async () => { for (const c of closers.reverse()) await c(); });

async function q(sql, params) {
  const c = new pg.Client({ connectionString: url }); await c.connect();
  try { return (await c.query(sql, params)).rows; } finally { await c.end(); }
}
/** One request; resolves { status, headers, body, tls }. */
function send(mod, opts, body) {
  return new Promise((res, rej) => {
    const r = mod.request(opts, (x) => { let b = ''; x.setEncoding('utf8'); x.on('data', (d) => { b += d; }); x.on('end', () => res({ status: x.statusCode, headers: x.headers, body: b, tls: x.socket?.getProtocol?.() ?? null })); });
    r.on('error', rej);
    if (body !== undefined) r.write(JSON.stringify(body));
    r.end();
  });
}

let world = null;
async function setup() {
  if (world) return world;
  const dir = mkdtempSync(path.join(tmpdir(), 'oc-lf11-tls-'));
  closers.push(async () => rmSync(dir, { recursive: true, force: true }));
  const gen = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
    '-keyout', path.join(dir, 'key.pem'), '-out', path.join(dir, 'cert.pem')], { encoding: 'utf8' });
  assert.equal(gen.status, 0, gen.stderr);
  const key = readFileSync(path.join(dir, 'key.pem')); const cert = readFileSync(path.join(dir, 'cert.pem'));

  await q("INSERT INTO tenants (id, code, name) VALUES ((SELECT coalesce(max(id), 0) + 1 FROM tenants), 'main', 'main') ON CONFLICT DO NOTHING");
  await S.createFirstOwner({ tenantCode: 'main', email: 'owner@main.local', password: PASSWORD, by: 'test' });
  // the template's options; the general rate limit is opt-in (the template does not turn it on), so it is on here with a small anonymous budget
  const s = await S.createServer({ profile: 'dev', openapi: true, auth: true, console: true, rateLimit: { limits: { anonymousIp: 5 } } });
  closers.push(() => s.close());
  await s.start({ port: 0, host: '127.0.0.1' });
  const appPort = s.app.server.address().port;

  const proxy = https.createServer({ key, cert }, (creq, cres) => {
    const xff = [creq.headers['x-forwarded-for'], creq.socket.remoteAddress].filter(Boolean).join(', ');
    const preq = http.request({ host: '127.0.0.1', port: appPort, localAddress: '127.0.0.1', method: creq.method, path: creq.url,
      headers: { ...creq.headers, 'x-forwarded-for': xff, 'x-forwarded-proto': 'https' } }, (pres) => { cres.writeHead(pres.statusCode, pres.headers); pres.pipe(cres); });
    preq.on('error', () => { cres.writeHead(502); cres.end(); });
    creq.pipe(preq);
  });
  await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
  closers.push(() => new Promise((r) => proxy.close(r)));
  const proxyPort = proxy.address().port;

  const json = (h, body) => ({ ...h, ...(body === undefined ? {} : { 'content-type': 'application/json' }) });
  const viaProxy = (from, method, p, { headers = {}, body } = {}) => send(https, { host: '127.0.0.1', port: proxyPort, servername: 'localhost', ca: cert, localAddress: from, method, path: p, headers: json(headers, body), agent: false }, body);
  const direct = (from, method, p, { headers = {}, body } = {}) => send(http, { host: '127.0.0.1', port: appPort, localAddress: from, method, path: p, headers: json(headers, body), agent: false }, body);
  const login = (fn, from, headers) => fn(from, 'POST', '/api/v1/auth/login', { headers, body: { tenantCode: 'main', email: 'owner@main.local', password: PASSWORD } });
  // the session row(s) a sign-in created (ids are random uuids: compare the sets, never order by id)
  const prefixOf = async (fn, from, headers) => {
    const before = new Set((await q('SELECT id FROM user_sessions')).map((x) => x.id));
    const r = await login(fn, from, headers);
    assert.equal(r.status, 200, r.body);
    const fresh = (await q('SELECT id, ip_prefix FROM user_sessions')).filter((x) => !before.has(x.id));
    assert.equal(fresh.length, 1, 'one new session per sign-in');
    return fresh[0].ip_prefix;
  };
  world = { viaProxy, direct, login, prefixOf };
  return world;
}

const cookie = (r, name) => [r.headers['set-cookie']].flat().find((c) => c?.startsWith(`${name}=`)) ?? '';
const attrs = (c) => c.split(';').slice(1).map((x) => x.trim());

test('LF-11 TLS proxy: cookies set over HTTPS are Secure, HttpOnly and SameSite=Strict (refresh cookie and console pass)', { skip, timeout: 120_000 }, async () => {
  const w = await setup();
  const r = await w.login(w.viaProxy, A);
  assert.equal(r.status, 200, r.body);
  assert.match(String(r.tls), /^TLSv1\.[23]$/, `the answer came over TLS (${r.tls})`);
  const rt = cookie(r, 'bizcity_rt');
  assert.ok(rt, 'a browser sign-in gets the refresh cookie');
  for (const a of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(attrs(rt).includes(a), `refresh cookie has ${a}: ${attrs(rt).join('; ')}`);
  const pass = await w.viaProxy(A, 'POST', '/api/v1/signin/next', { headers: { authorization: `Bearer ${JSON.parse(r.body).data.accessToken}` } });
  assert.equal(pass.status, 200, pass.body);
  const cp = cookie(pass, 'bizcity_console');
  assert.ok(cp, 'the owner gets the console pass');
  for (const a of ['HttpOnly', 'Secure', 'SameSite=Strict']) assert.ok(attrs(cp).includes(a), `console pass has ${a}: ${attrs(cp).join('; ')}`);
});

test('LF-11 TLS proxy: the session records the real client; X-Forwarded-For counts only from the listed proxy', { skip, timeout: 120_000 }, async () => {
  const w = await setup();
  assert.equal(await w.prefixOf(w.viaProxy, A), '127.0.5.*', 'through the proxy: the client, not the proxy (127.0.0.*)');
  assert.equal(await w.prefixOf(w.viaProxy, A, { 'x-forwarded-for': '198.51.100.7' }), '127.0.5.*', 'a forged X-Forwarded-For sent through the proxy does not pick the address (the proxy appends the real one)');
  assert.equal(await w.prefixOf(w.direct, SPOOF, { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' }), '127.0.7.*', 'straight to the app: X-Forwarded-For from an unlisted address is ignored');
});

test('LF-11 TLS proxy: the IP rate limit counts the real client behind the proxy, and forged X-Forwarded-For does not reset it', { skip, timeout: 120_000 }, async () => {
  const w = await setup();
  const until429 = async (fn, from, hdr = () => ({})) => { for (let i = 1; i <= 10; i++) { const r = await fn(from, 'GET', '/api/v1/auth/me', { headers: hdr(i) }); if (r.status === 429) return { i, r }; } return null; };
  const c = await until429(w.viaProxy, C);
  assert.ok(c, 'client C is limited after its anonymous budget');
  assert.equal(c.i, 6, 'after exactly 5 anonymous requests');
  assert.equal(JSON.parse(c.r.body).error.code, 'RATE_LIMITED');
  assert.ok(Number(c.r.headers['retry-after']) >= 1, 'Retry-After');
  const d = await w.viaProxy(D, 'GET', '/api/v1/auth/me');
  assert.notEqual(d.status, 429, 'client D behind the same proxy has its own budget');
  const e = await until429(w.direct, E, (i) => ({ 'x-forwarded-for': `203.0.113.${i}` }));
  assert.ok(e && e.i === 6, 'a client changing X-Forwarded-For on each request straight to the app is still limited after 5');
  const viaB = await until429(w.viaProxy, B, (i) => ({ 'x-forwarded-for': `198.51.100.${i}` }));
  assert.ok(viaB && viaB.i === 6, 'the same through the proxy: the forged hop is not the one that counts');
});

test('LF-11 TLS proxy guard: the core never reads X-Forwarded-Proto / X-Forwarded-Host or the request scheme, and does not turn on Fastify trustProxy', () => {
  const roots = ['../../platform/src', '../src'].map((p) => fileURLToPath(new URL(p, import.meta.url)));
  const hits = [];
  const walk = (d) => { for (const n of readdirSync(d)) { const f = path.join(d, n); if (statSync(f).isDirectory()) walk(f); else if (/\.(ts|mjs)$/.test(n)) {
    readFileSync(f, 'utf8').split('\n').forEach((l, i) => { const code = l.replace(/\/\/.*$/, '').trim(); if (!code || code.startsWith('*')) return;
      if (/x-forwarded-proto|x-forwarded-host|\breq(uest)?\.protocol\b|trustProxy\s*:/i.test(code)) hits.push(`${path.relative(process.cwd(), f)}:${i + 1}`); }); } } };
  roots.forEach(walk);
  assert.deepEqual(hits, [], 'no code path decides anything from a forwarded scheme or host');
});
