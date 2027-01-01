// [2026-12-28 10:08 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB15-R2 — hồ sơ container của mẫu tarball-app, chạy thật bằng Docker (không cần TEST_DATABASE_URL: Postgres là service của compose):
//   đóng gói lõi hiện tại vào app/vendor (tools/dong-goi.mjs --goc file:/app/vendor/), chép mẫu ra thư mục tạm ngoài repo, .env sinh ngẫu nhiên (không commit),
//   `docker compose up -d --build` ⇒ setup (migrate · install · bootstrap) xong ⇒ app healthy (HEALTHCHECK trên /api/v1/system/health/ready);
//   cổng chỉ mở trên 127.0.0.1; image chạy bằng user không phải root và không mang bí mật; đăng nhập chủ đầu tiên, đổi mật khẩu tạm, CRUD hello.note;
//   `docker compose down` (giữ volume) ⇒ `up -d` ⇒ dữ liệu + mật khẩu mới còn. Không có Docker ⇒ SKIP (không phải PASS). Dọn: `down -v --rmi local`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
// [2026-12-30 11:17 PM Johnny Chu - Chu Hoàng Anh] L-305 — `compose up` công bố APP_PORT: cổng bị giành ⇒ đổi APP_PORT trong .env, up lại (tối đa 5 lần), có dòng log
import { freePort, withPortRetry } from '../../platform/test/_port-retry.mjs';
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
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));
const docker = spawnSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', timeout: 30_000 });
const skip = docker.status !== 0 ? `Docker không chạy (${(docker.stderr || docker.error?.message || '').trim().split('\n')[0].slice(0, 120)})` : false;

test('OB15-R2 compose: build image, Postgres + app, healthy, owner sign-in, CRUD, down/up giữ dữ liệu', { skip, timeout: 1_800_000 }, async () => {
  sweepStale(STACKS.obt15); // [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — stacks of earlier killed runs of this test
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-ob15-')));
  assert.ok(!within(tmp, REPO));
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !within(src, path.join(TPL, 'test')) && !src.split(path.sep).includes('node_modules') && !src.split(path.sep).includes('data') });
  const vendor = path.join(app, 'vendor');
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, vendor, '--goc', 'file:/app/vendor/'], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `đóng gói lõi hỏng: ${(pack.stdout + pack.stderr).slice(-1500)}`);
  // [2026-12-31 09:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 CATALOG-TARBALL (L-334) — keep the core tarballs the app needs, read from package.json (was a hand list without catalog)
  keepCoreTarballs(vendor, JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8')).dependencies);
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  for (const k of Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/'))) pj.dependencies[k] = `file:./vendor/${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  delete pj.devDependencies; // CLI (doctor) không vào image
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));

  let port = await freePort();
  const secret = { POSTGRES_PASSWORD: randomBytes(18).toString('hex'), JWT_SECRET: randomBytes(32).toString('hex') };
  const envText = readFileSync(path.join(app, '.env.example'), 'utf8')
    .replace(/^POSTGRES_PASSWORD=.*$/m, `POSTGRES_PASSWORD=${secret.POSTGRES_PASSWORD}`).replace(/^JWT_SECRET=.*$/m, `JWT_SECRET=${secret.JWT_SECRET}`).replace(/^APP_PORT=.*$/m, `APP_PORT=${port}`);
  writeFileSync(path.join(app, '.env'), envText);
  const project = `obt15${randomBytes(3).toString('hex')}`;
  const image = `${project}-app:local`;
  const dc = (args, timeout = 900_000) => spawnSync('docker', ['compose', '-p', project, ...args], { cwd: app, encoding: 'utf8', timeout, env: { ...process.env, APP_IMAGE: image } });
  // [2027-01-01 12:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 L-388 (finding 2) — the stack comes down from finally, or from the exit / signal hook if the run is cut short
  const teardown = teardownOnce(() => { dc(['down', '-v'], 300_000); spawnSync('docker', ['image', 'rm', '-f', image], { encoding: 'utf8' }); rmSync(tmp, { recursive: true, force: true }); });
  const times = {};
  const t = async (name, fn) => { const s = Date.now(); try { return await fn(); } finally { times[name] = Math.round((Date.now() - s) / 100) / 10; } };
  let base = `http://127.0.0.1:${port}/api/v1`;
  const TAKEN = /port is already allocated|address already in use|EADDRINUSE|ports are not available/i;
  const upOn = (args) => withPortRetry(async (p) => {
    if (p !== port) { writeFileSync(path.join(app, '.env'), readFileSync(path.join(app, '.env'), 'utf8').replace(/^APP_PORT=.*$/m, `APP_PORT=${p}`)); port = p; base = `http://127.0.0.1:${port}/api/v1`; }
    const r = dc(args);
    return { taken: r.status !== 0 && TAKEN.test(r.stdout + r.stderr), value: r };
  }, { port, label: `ob15 compose ${args.join(' ')}` }).then((x) => x.value);
  const ready = async () => {
    for (let i = 0; i < 120; i += 1) {
      try { const r = await fetch(`${base}/system/health/ready`); if (r.status === 200) return r.json(); } catch { /* chưa nghe */ }
      await sleep(2000);
    }
    throw new Error(`app không sẵn sàng: ${(dc(['logs', '--tail', '80', 'setup', 'app']).stdout || '').slice(-3000)}`);
  };
  const health = async () => {
    for (let i = 0; i < 60; i += 1) {
      const id = dc(['ps', '-q', 'app']).stdout.trim();
      const h = id ? spawnSync('docker', ['inspect', '-f', '{{.State.Health.Status}}', id], { encoding: 'utf8' }).stdout.trim() : '';
      if (h === 'healthy') return h;
      await sleep(2000);
    }
    return 'not healthy';
  };
  const post = (p, body, token, extra = {}) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...extra }, body: JSON.stringify(body) });
  const patch = (p, body, token, key) => fetch(base + p, { method: 'PATCH', headers: { 'content-type': 'application/json', authorization: `Bearer ${token}`, 'idempotency-key': key }, body: JSON.stringify(body) });
  const get = (p, token) => fetch(base + p, { headers: { authorization: `Bearer ${token}` } });

  try {
    const up = await t('up --build', () => upOn(['up', '-d', '--build']));
    assert.equal(up.status, 0, `compose up hỏng: ${(up.stdout + up.stderr).slice(-3000)}`);
    const rd = await t('ready', ready);
    for (const k of ['database', 'schema', 'modules']) assert.equal(rd.data.checks[k], 'pass', JSON.stringify(rd.data));
    assert.equal(await t('healthy', health), 'healthy', 'HEALTHCHECK của image');

    // cổng chỉ trên 127.0.0.1; image: user node, không mang bí mật
    assert.equal(dc(['port', 'app', '4100']).stdout.trim(), `127.0.0.1:${port}`);
    const cfg = JSON.parse(spawnSync('docker', ['image', 'inspect', image, '--format', '{{json .Config}}'], { encoding: 'utf8' }).stdout);
    assert.equal(cfg.User, 'node');
    const baked = JSON.stringify(cfg.Env ?? []);
    for (const v of Object.values(secret)) assert.ok(!baked.includes(v), 'image không mang bí mật');
    assert.ok(!/DATABASE_URL|JWT_SECRET|POSTGRES_PASSWORD/.test(baked), `Env của image: ${baked}`);
    const ls = spawnSync('docker', ['run', '--rm', '--entrypoint', 'sh', image, '-c', 'ls -a /app; id -u'], { encoding: 'utf8' }).stdout;
    assert.doesNotMatch(ls, /^\.env$|^vendor$|^\.owner-signin\.txt$/m, ls);
    assert.match(ls, /^1000$/m, 'uid không phải root');

    // đăng nhập chủ đầu tiên (tệp một lần trên volume setup), đổi mật khẩu tạm
    const sr = dc(['run', '--rm', '--no-deps', 'setup', 'cat', '/run/setup/owner-signin.txt'], 120_000);
    assert.equal(sr.status, 0, sr.stdout + sr.stderr);
    const kv = Object.fromEntries(sr.stdout.split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1).trim()]));
    const l1 = await (await post('/auth/login', { tenantCode: kv.tenant, email: kv.email, password: kv.password })).json();
    assert.equal(l1.data?.mustChangePassword, true, JSON.stringify(l1));
    const newPw = `Compose-${randomBytes(6).toString('hex')}!`;
    const ch = await (await post('/auth/change-password', { currentPassword: kv.password, newPassword: newPw }, l1.data.accessToken)).json();
    const tok = ch.data?.accessToken;
    assert.ok(tok, JSON.stringify(ch));

    // CRUD hello.note
    const c1 = await post('/hello/notes', { title: 'Before restart', body: 'kept' }, tok, { 'idempotency-key': `ob15-${project}-1` });
    const n1 = (await c1.json()).data;
    assert.ok(c1.ok, JSON.stringify(n1));
    const c2 = await (await post('/hello/notes', { title: 'To archive' }, tok, { 'idempotency-key': `ob15-${project}-2` })).json();
    assert.equal((await get(`/hello/notes/${n1.id}`, tok)).status, 200);
    const up1 = await patch(`/hello/notes/${n1.id}`, { title: 'Updated before restart' }, tok, `ob15-${project}-3`);
    assert.ok(up1.ok, await up1.text());
    const ar = await post(`/hello/notes/${c2.data.id}/archive`, {}, tok, { 'idempotency-key': `ob15-${project}-4` });
    assert.ok(ar.ok, await ar.text());
    const list1 = (await (await get('/hello/notes?limit=10', tok)).json()).data.data; // envelope { ok, data: { data: [...], meta } }
    assert.deepEqual(list1.map((x) => x.title), ['Updated before restart']);

    // down (volumes giữ) ⇒ up ⇒ dữ liệu và mật khẩu mới còn
    const down = await t('down', () => dc(['down']));
    assert.equal(down.status, 0, down.stdout + down.stderr);
    const up2 = await t('up again', () => upOn(['up', '-d']));
    assert.equal(up2.status, 0, up2.stdout + up2.stderr);
    await t('ready again', ready);
    const again = dc(['logs', 'setup']).stdout;
    assert.match(again, /OWNER exists for tenant main/, 'lần hai bootstrap không tạo chủ mới');
    const l2 = await (await post('/auth/login', { tenantCode: kv.tenant, email: kv.email, password: newPw })).json();
    assert.equal(l2.data?.mustChangePassword, false, JSON.stringify(l2));
    const list2 = (await (await get('/hello/notes?limit=10', l2.data.accessToken)).json()).data.data;
    assert.deepEqual(list2.map((x) => x.title), ['Updated before restart'], 'dữ liệu còn sau down/up');
    console.log(`OB15 compose times (s): ${JSON.stringify(times)}`);
  } finally {
    teardown();
  }
});
