// [2026-12-30 11:13 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN-COMPOSE — owner 2026-12-30 (option 3), real compose run of templates/tarball-app (pattern of
//   OB-L4's ob15-compose.test.mjs, which is not changed): core packed into app/vendor, template copied outside the repo, random .env (never committed).
//   1) an .env from before (no APP_RUNTIME_PASSWORD) still starts: ready, checks.role = warn (owner login + DB_SET_ROLE), the runtime role has no LOGIN;
//   2) the same app switched by adding APP_RUNTIME_PASSWORD and `up -d`: setup re-runs migrate (LOGIN given), the app logs in as the runtime role,
//      checks.role = pass, and PostgreSQL shows the app's sessions under the runtime role, none under the owner. No Docker ⇒ SKIP (not a PASS).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { appendFileSync, cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { createServer as netServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { keepCoreTarballs } from './fixtures/core-tarballs.mjs';
import { STACKS, sweepStale, teardownOnce } from './fixtures/compose-stack.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const within = (p, base) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const freePort = () => new Promise((ok) => { const s = netServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
const skip = docker.status !== 0 ? `Docker is not running (${(docker.stderr || docker.error?.message || '').trim().split('\n')[0].slice(0, 120)})` : false;

test('RTLOGIN compose: an older .env keeps DB_SET_ROLE (role warn); adding APP_RUNTIME_PASSWORD switches the app to the runtime login (role pass)', { skip, timeout: 1_800_000 }, async () => {
  sweepStale(STACKS.rtlc); // [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — stacks of earlier killed runs of this test
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-rtlc-')));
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

  const port = await freePort();
  const owner = { user: 'app_owner', pw: randomBytes(18).toString('hex'), db: 'myapp' };
  const runtimeRole = 'myapp_runtime';
  const runtimePw = randomBytes(24).toString('hex');
  const envText = readFileSync(path.join(app, '.env.example'), 'utf8')
    .replace(/^APP_RUNTIME_PASSWORD=.*\n/m, '') // an .env written before this release
    .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${owner.pw}`).replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${randomBytes(32).toString('hex')}`).replace(/^APP_PORT=.*$/m, `APP_PORT=${port}`);
  assert.doesNotMatch(envText, /^APP_RUNTIME_PASSWORD=/m);
  writeFileSync(path.join(app, '.env'), envText);
  const project = `rtlc${randomBytes(3).toString('hex')}`;
  const image = `${project}-app:local`;
  const dc = (args, timeout = 900_000) => spawnSync('docker', ['compose', '-p', project, ...args], { cwd: app, encoding: 'utf8', timeout, env: { ...process.env, APP_IMAGE: image } });
  // [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — the stack comes down from finally, or from the exit / signal hook if the run is cut short
  const teardown = teardownOnce(() => { dc(['down', '-v'], 300_000); spawnSync('docker', ['image', 'rm', '-f', image], { encoding: 'utf8' }); rmSync(tmp, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}/api/v1`;
  const ready = async (want) => {
    let last = '';
    for (let i = 0; i < 120; i += 1) {
      try {
        const r = await fetch(`${base}/system/health/ready`);
        if (r.status === 200) { const j = await r.json(); last = JSON.stringify(j.data?.checks); if (j.data?.checks?.role === want) return j.data; }
      } catch { /* not listening yet */ }
      await sleep(2000);
    }
    throw new Error(`no ready with role=${want} (last ${last}): ${(dc(['logs', '--tail', '80', 'setup', 'app']).stdout || '').slice(-3000)}`);
  };
  const psql = (sql) => {
    const r = dc(['exec', '-T', 'db', 'psql', '-U', owner.user, '-d', owner.db, '-Atc', sql], 60_000);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    return r.stdout.trim();
  };
  const appSessions = () => psql(`select usename from pg_stat_activity where datname = '${owner.db}' and backend_type = 'client backend' and pid <> pg_backend_pid() order by 1`).split('\n').filter(Boolean);

  try {
    // 1) older .env
    const up = dc(['up', '-d', '--build']);
    assert.equal(up.status, 0, `compose up failed: ${(up.stdout + up.stderr).slice(-3000)}`);
    const r1 = await ready('warn');
    for (const k of ['database', 'schema', 'modules']) assert.equal(r1.checks[k], 'pass', JSON.stringify(r1));
    assert.equal(psql(`select rolcanlogin from pg_roles where rolname = '${runtimeRole}'`), 'f', 'no password ⇒ the runtime role stays NOLOGIN');
    assert.ok(appSessions().includes(owner.user), 'the app connects with the owner login and switches down');

    // 2) switch: add the password, `up -d` re-runs setup (migrate gives LOGIN) and recreates the app with the runtime login
    appendFileSync(path.join(app, '.env'), `APP_RUNTIME_PASSWORD=${runtimePw}\n`);
    const up2 = dc(['up', '-d']);
    assert.equal(up2.status, 0, `compose up (switch) failed: ${(up2.stdout + up2.stderr).slice(-3000)}`);
    assert.match(dc(['logs', 'setup']).stdout, /APPLIED 0/, 'setup ran again with the new .env (recreated container: migrate applies nothing new, then gives LOGIN)');
    const r2 = await ready('pass');
    assert.equal(r2.checks.database, 'pass');
    assert.equal(psql(`select rolcanlogin from pg_roles where rolname = '${runtimeRole}'`), 't');
    const s2 = appSessions();
    assert.ok(s2.includes(runtimeRole), `sessions: ${s2}`);
    assert.ok(!s2.includes(owner.user), `the running app holds no owner session: ${s2}`);
    const id = dc(['ps', '-q', 'app']).stdout.trim();
    const cenv = JSON.stringify(JSON.parse(spawnSync('docker', ['inspect', '-f', '{{json .Config.Env}}', id], { encoding: 'utf8' }).stdout));
    assert.ok(!cenv.includes(owner.pw), 'the app container does not carry the owner password');
  } finally {
    teardown();
  }
});
