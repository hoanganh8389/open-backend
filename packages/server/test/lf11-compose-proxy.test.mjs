// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 12:50 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 9 — M4 one host: the template's trusted-proxy advice on a RUNNING compose stack.
//   Slice 6 proved the core behind a TLS proxy in-process; the README's advice (list the address the app sees for the proxy — through the
//   published port that is the compose network's gateway) was never tried on a real stack. Here: the tarball template is built and started
//   with its own compose project name (as ob15-compose does), a TLS proxy runs in this process in front of the published 127.0.0.1 port, and:
//   (1) without BIZCITY_TRUSTED_PROXIES every client is recorded as one address (what the app sees for the proxy);
//   (2) the README's command gives the gateway; with it in .env and the app recreated, sessions carry each client's own prefix;
//   (3) the login throttle (login.ip, 50 per 15 min) counts clients behind the proxy separately — about 50 sequential failed sign-ins, no load.
//   Cleans up only what it started: its project (down -v), its image, its temp folder. No Docker or no openssl ⇒ SKIP, never PASS.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import path from 'node:path';
import https from 'node:https';
import http from 'node:http';
import { fileURLToPath } from 'node:url';
import { freePort, withPortRetry } from '../../platform/test/_port-retry.mjs';
import { PROJECT_RE, staleOwnProjects } from './fixtures/lf11-own-stack.mjs';
import { keepCoreTarballs } from './fixtures/core-tarballs.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const within = (p, base) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const A = '127.0.5.5', B = '127.0.6.6';
const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
const ossl = spawnSync('openssl', ['version'], { encoding: 'utf8' });
const skip = docker.status !== 0 ? `no Docker here (${(docker.stderr || docker.error?.message || '').trim().split('\n')[0].slice(0, 120)})`
  : (ossl.error || ossl.status !== 0) ? 'no openssl here — the test makes its own self-signed certificate' : false;

// [2026-12-31 09:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-381 PR (OB-L0 2026-12-31: a stack of this test ran 3 h, Docker ran out of subnets) — teardown that also survives a
//   killed run. finally covers a failing test; a run killed before finally (timeout of the caller, Ctrl+C, SIGTERM) is covered by the exit / signal hook,
//   and a run killed hard (SIGKILL) by the sweep at the next start: a stack of THIS test (project oclf11cpx<6 hex>) older than 2 h is taken down.
// [2026-12-31 09:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 (OB-L0) — only stacks that are this test's by project prefix AND working dir (fixtures/lf11-own-stack.mjs, unit-tested)
function sweepStale(maxAgeMs = 2 * 3600_000) {
  const ls = spawnSync('docker', ['ps', '-a', '--filter', 'label=com.docker.compose.project', '--format', '{{.ID}}\t{{.Label "com.docker.compose.project"}}\t{{.Label "com.docker.compose.project.working_dir"}}'], { encoding: 'utf8', timeout: 60_000 });
  const rows = [];
  for (const line of (ls.stdout || '').split('\n').filter(Boolean)) {
    const [id, project, workingDir] = line.trim().split('\t');
    if (!PROJECT_RE.test(project ?? '')) continue; // never even inspect a container of another project
    rows.push({ project, workingDir, created: Date.parse(spawnSync('docker', ['inspect', '-f', '{{.Created}}', id], { encoding: 'utf8', timeout: 30_000 }).stdout.trim()) });
  }
  const old = staleOwnProjects(rows, Date.now(), maxAgeMs);
  for (const proj of old) {
    spawnSync('docker', ['compose', '-p', proj, 'down', '-v'], { encoding: 'utf8', timeout: 300_000 });
    spawnSync('docker', ['image', 'rm', '-f', `${proj}-app:local`], { encoding: 'utf8' });
  }
  return old;
}
/** Runs `stop` once: from finally, or from process exit / SIGINT / SIGTERM when the run is cut short. */
function teardownOnce(stop) {
  let done = false;
  const run = () => { if (done) return; done = true; try { stop(); } catch { /* nuot-loi: teardown on the way out, nothing left to report to */ } };
  const onSig = (sig) => () => { run(); process.exit(sig === 'SIGINT' ? 130 : 143); };
  const hooks = [['SIGINT', onSig('SIGINT')], ['SIGTERM', onSig('SIGTERM')]];
  process.once('exit', run);
  for (const [sig, h] of hooks) process.once(sig, h);
  return () => { run(); process.off('exit', run); for (const [sig, h] of hooks) process.off(sig, h); };
}

function send(mod, opts, body) {
  return new Promise((res, rej) => {
    const r = mod.request(opts, (x) => { let b = ''; x.setEncoding('utf8'); x.on('data', (d) => { b += d; }); x.on('end', () => res({ status: x.statusCode, headers: x.headers, body: b })); });
    r.on('error', rej);
    if (body !== undefined) r.write(JSON.stringify(body));
    r.end();
  });
}

test('LF-11 compose: behind a TLS proxy the README advice (trust the compose gateway) gives each client its own address in sessions and in the login throttle', { skip, timeout: 1_800_000 }, async (t) => {
  const swept = sweepStale(); // [2026-12-31 09:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 — stacks of earlier killed runs
  if (swept.length) t.diagnostic(`took down stale stacks of earlier runs: ${swept.join(', ')}`);
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-lf11-cpx-')));
  assert.ok(!within(tmp, REPO));
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !within(src, path.join(TPL, 'test')) && !src.split(path.sep).includes('node_modules') && !src.split(path.sep).includes('data') });
  const vendor = path.join(app, 'vendor');
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, vendor, '--goc', 'file:/app/vendor/'], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `packing the core failed: ${(pack.stdout + pack.stderr).slice(-1500)}`);
  // [2026-12-31 09:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 CATALOG-TARBALL (L-334) — keep the core tarballs the app needs, read from package.json (was a hand list without catalog)
  keepCoreTarballs(vendor, JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')).dependencies);
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  for (const k of Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/'))) pj.dependencies[k] = `file:./vendor/${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  delete pj.devDependencies;
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));

  let port = await freePort();
  const envFile = path.join(app, '.env');
  writeFileSync(envFile, readFileSync(path.join(app, '.env.example'), 'utf8')
    .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${randomBytes(18).toString('hex')}`).replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`).replace(/^APP_PORT=.*$/m, `APP_PORT=${port}`));
  const envVal = (k) => (readFileSync(envFile, 'utf8').match(new RegExp(`^${k}=(.*)$`, 'm')) ?? [])[1];
  const project = `oclf11cpx${randomBytes(3).toString('hex')}`;
  const image = `${project}-app:local`;
  const dc = (args, timeout = 900_000) => spawnSync('docker', ['compose', '-p', project, ...args], { cwd: app, encoding: 'utf8', timeout, env: { ...process.env, APP_IMAGE: image } });
  const TAKEN = /port is already allocated|address already in use|EADDRINUSE|ports are not available/i;
  const upOn = (args) => withPortRetry(async (p) => {
    if (p !== port) { writeFileSync(envFile, readFileSync(envFile, 'utf8').replace(/^APP_PORT=.*$/m, `APP_PORT=${p}`)); port = p; }
    const r = dc(args);
    return { taken: r.status !== 0 && TAKEN.test(r.stdout + r.stderr), value: r };
  }, { port, label: `lf11 compose-proxy ${args.join(' ')}` }).then((x) => x.value);
  const ready = async () => {
    for (let i = 0; i < 120; i += 1) {
      try { const r = await fetch(`http://127.0.0.1:${port}/api/v1/system/health/ready`); if (r.status === 200) return; } catch { /* not listening yet */ }
      await sleep(2000);
    }
    throw new Error(`app not ready: ${(dc(['logs', '--tail', '80', 'setup', 'app']).stdout || '').slice(-3000)}`);
  };
  const psql = (sqlText) => {
    const r = dc(['exec', '-T', 'db', 'psql', '-U', envVal('POSTGRES_USER'), '-d', envVal('POSTGRES_DB'), '-tAc', sqlText], 60_000);
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim().split('\n').filter(Boolean);
  };

  let proxy;
  // [2026-12-31 09:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 — the stack comes down from finally, or from the exit / signal hook if the run is cut short
  const teardown = teardownOnce(() => { dc(['down', '-v'], 300_000); spawnSync('docker', ['image', 'rm', '-f', image], { encoding: 'utf8' }); rmSync(tmp, { recursive: true, force: true }); });
  try {
    const up = await upOn(['up', '-d', '--build']);
    assert.equal(up.status, 0, `compose up failed: ${(up.stdout + up.stderr).slice(-3000)}`);
    await ready();

    // throwaway certificate + the proxy in front of the published port (like nginx / Caddy on the host)
    const gen = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-addext', 'subjectAltName=DNS:localhost',
      '-keyout', path.join(tmp, 'key.pem'), '-out', path.join(tmp, 'cert.pem')], { encoding: 'utf8' });
    assert.equal(gen.status, 0, gen.stderr);
    const key = readFileSync(path.join(tmp, 'key.pem')); const cert = readFileSync(path.join(tmp, 'cert.pem'));
    proxy = https.createServer({ key, cert }, (creq, cres) => {
      const xff = [creq.headers['x-forwarded-for'], creq.socket.remoteAddress].filter(Boolean).join(', ');
      const preq = http.request({ host: '127.0.0.1', port, method: creq.method, path: creq.url, headers: { ...creq.headers, 'x-forwarded-for': xff, 'x-forwarded-proto': 'https' } },
        (pres) => { cres.writeHead(pres.statusCode, pres.headers); pres.pipe(cres); });
      preq.on('error', () => { cres.writeHead(502); cres.end(); });
      creq.pipe(preq);
    });
    await new Promise((r) => proxy.listen(0, '127.0.0.1', r));
    const proxyPort = proxy.address().port;
    const via = (from, p, body) => send(https, { host: '127.0.0.1', port: proxyPort, servername: 'localhost', ca: cert, localAddress: from, method: 'POST', path: p, headers: { 'content-type': 'application/json' }, agent: false }, body);

    // first owner: one-time file on the setup volume, change the temporary password (direct, not through the proxy)
    const sr = dc(['run', '--rm', '--no-deps', 'setup', 'cat', '/run/setup/owner-signin.txt'], 120_000);
    assert.equal(sr.status, 0, sr.stdout + sr.stderr);
    const kv = Object.fromEntries(sr.stdout.split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
    const base = () => `http://127.0.0.1:${port}/api/v1`;
    const l1 = await (await fetch(`${base()}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: kv.tenant, email: kv.email, password: kv.password }) })).json();
    const pw = `Proxy-${randomBytes(6).toString('hex')}!`;
    const ch = await fetch(`${base()}/auth/change-password`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${l1.data.accessToken}` }, body: JSON.stringify({ currentPassword: kv.password, newPassword: pw }) });
    assert.ok(ch.ok, await ch.text());
    const login = (from) => via(from, '/api/v1/auth/login', { tenantCode: kv.tenant, email: kv.email, password: pw });
    const prefixOf = async (from) => {
      const before = new Set(psql('SELECT id FROM user_sessions'));
      const r = await login(from);
      assert.equal(r.status, 200, r.body);
      const fresh = psql('SELECT id || \' \' || coalesce(ip_prefix, \'-\') FROM user_sessions').map((x) => x.split(' ')).filter(([id]) => !before.has(id));
      assert.equal(fresh.length, 1, `one new session: ${JSON.stringify(fresh)}`);
      return fresh[0][1];
    };

    // (1) as shipped (BIZCITY_TRUSTED_PROXIES empty): both clients are the same address
    const seenA = await prefixOf(A); const seenB = await prefixOf(B);
    t.diagnostic(`without a trusted proxy: client A recorded as ${seenA}, client B as ${seenB}`);
    assert.equal(seenA, seenB, 'without the setting every client behind the proxy is one address');
    assert.notEqual(seenA, '127.0.5.*');

    // (2) the README's command: the compose network's gateway
    const gw = spawnSync('docker', ['network', 'inspect', `${project}_default`, '--format', '{{(index .IPAM.Config 0).Gateway}}'], { encoding: 'utf8' }).stdout.trim();
    t.diagnostic(`README command gives gateway ${gw}`);
    assert.match(gw, /^\d+\.\d+\.\d+\.\d+$/, 'the README command prints an address');
    assert.equal(`${gw.split('.').slice(0, 3).join('.')}.*`, seenA, `the address the app sees (${seenA}) is the gateway the README names (${gw})`);
    writeFileSync(envFile, `${readFileSync(envFile, 'utf8').replace(/^#? ?BIZCITY_TRUSTED_PROXIES=.*$/m, '')}\nBIZCITY_TRUSTED_PROXIES=${gw}\n`);
    const re = await upOn(['up', '-d']);
    assert.equal(re.status, 0, re.stdout + re.stderr);
    await ready();
    assert.equal(await prefixOf(A), '127.0.5.*', 'with the gateway listed, client A is recorded as itself');
    assert.equal(await prefixOf(B), '127.0.6.*', 'and client B as itself');

    // (3) the login throttle counts them apart: A uses up its 50 failed sign-ins (unknown e-mails, so no account lock), B is not throttled
    const wrong = (from, i) => via(from, '/api/v1/auth/login', { tenantCode: kv.tenant, email: `nobody-${i}@main.local`, password: 'wrong-password-123' });
    let last = null; let n = 0;
    for (; n < 60 && last?.status !== 429; n++) last = await wrong(A, n);
    t.diagnostic(`client A throttled after ${n} failed sign-ins: ${last.status}`);
    assert.equal(last.status, 429, last.body);
    assert.ok(n >= 50, `not before the limit (${n})`);
    const b = await wrong(B, 999);
    assert.notEqual(b.status, 429, `client B behind the same proxy is not throttled: ${b.body}`);
  } finally {
    if (proxy) await new Promise((r) => proxy.close(r));
    teardown();
  }
});
