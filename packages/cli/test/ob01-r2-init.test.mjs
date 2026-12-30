// [2026-12-28 08:26 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB01R2 — `bizcity init <dir>` từ gói CLI ĐÃ ĐÓNG (tools/dong-goi.mjs, cùng cách phát hành), trong thư mục tạm NGOÀI kho:
//   init → chạy ĐÚNG các lệnh init in ra (npm install · migrate · install · bootstrap = tạo chủ · start) → đăng nhập, đổi mật khẩu, tạo + đọc một hello.note qua HTTP,
//   Postgres thật. Khoá trong .env sinh mới mỗi lần, không bao giờ in ra (stdout / stderr của init và mọi bước sau); thư mục có tệp ⇒ từ chối, không ghi đè.
//   In thời gian init → bản ghi đầu tiên. OB01R2_REL=<thư mục> dùng lại bộ gói đã đóng (máy dev), bỏ trống ⇒ đóng mới (≈ 2 phút).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip, tenCsdl } from '../../platform/test/_csdl.mjs';
// [2026-12-30 10:42 PM Johnny Chu - Chu Hoàng Anh] L-305 — app do init dựng chạy trên cổng trống: cổng bị giành (EADDRINUSE trước READY) ⇒ đổi PORT trong .env của app, thử lại, có dòng log
import { freePort, startOnPortZero } from '../../platform/test/_port-retry.mjs';

const run = promisify(execFile);
const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'cli', 'package.json'), 'utf8')).version;
const WIN = process.platform === 'win32';
const NPM = WIN ? 'npm.cmd' : 'npm';
const NPM_FLAGS = ['--no-audit', '--no-fund', '--no-package-lock', '--prefer-offline'];
// env của tiến trình con: bỏ mọi biến mà .env phải cấp (Node --env-file KHÔNG ghi đè biến đã có ⇒ còn biến của máy test là đo sai)
const STRIP = ['DATABASE_URL', 'JWT_SECRET', 'BIZCITY_SECRETS_KEY', 'DB_SET_ROLE', 'APP_RUNTIME_ROLE', 'PORT', 'NODE_ENV', 'TENANT_CODE', 'BIZCITY_SERVER', 'BIZCITY_API_KEY', 'BIZCITY_TOKEN', 'OPENSILK_CORE_DIR', 'OPENSILK_ROOT', 'TEST_DATABASE_URL'];
const cleanEnv = (extra = {}) => { const e = { ...process.env, OTEL_SDK_DISABLED: 'true', ...extra }; for (const k of STRIP) if (!(k in extra)) delete e[k]; return e; };

let HOME, REL, BIN, dbUrl, port, role;
const outputs = []; // mọi stdout / stderr đã thấy — kiểm khoá không lọt
const keep = (r) => { outputs.push(String(r.stdout ?? ''), String(r.stderr ?? '')); return r; };
const init = async (dir, args = [], env = cleanEnv()) => {
  const r = await run(process.execPath, [BIN, 'init', dir, ...args, '--json'], { cwd: HOME, env, encoding: 'utf8' }).catch((e) => e);
  keep(r);
  return { status: r.code ?? 0, res: JSON.parse(String(r.stdout).trim().split('\n').pop()), out: `${r.stdout}${r.stderr}` };
};
const envOf = (dir) => Object.fromEntries(readFileSync(path.join(dir, '.env'), 'utf8').split(/\r?\n/).filter((l) => /^[A-Z_]+=/.test(l)).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

before(async () => {
  if (skip) return;
  HOME = mkdtempSync(path.join(tmpdir(), 'ob01r2-'));
  const rel = path.relative(REPO, HOME);
  assert.ok(rel.startsWith('..') || path.isAbsolute(rel), `thư mục thử ${HOME} phải nằm ngoài kho`);
  REL = process.env.OB01R2_REL ? path.resolve(process.env.OB01R2_REL) : path.join(HOME, 'rel');
  if (!process.env.OB01R2_REL) keep(await run(process.execPath, ['tools/dong-goi.mjs', VER, REL, '--goc', `file:${REL.split(path.sep).join('/')}/`], { cwd: REPO, encoding: 'utf8', maxBuffer: 1 << 26, timeout: 600_000 }));
  assert.ok(existsSync(path.join(REL, `bizcity-cli-${VER}.tgz`)), `thiếu gói CLI trong ${REL}`);
  // CLI cài bằng npm thường, như người dùng cài toàn cục / npx — không đường dẫn nào trỏ về kho
  const cliHome = path.join(HOME, 'cli');
  mkdirSync(cliHome);
  writeFileSync(path.join(cliHome, 'package.json'), '{ "private": true, "type": "module" }\n');
  keep(await run(NPM, ['install', path.join(REL, `bizcity-cli-${VER}.tgz`), ...NPM_FLAGS], { cwd: cliHome, encoding: 'utf8', shell: WIN, timeout: 600_000 }));
  BIN = path.join(cliHome, 'node_modules', '@bizcity', 'cli', 'bin', 'bizcity.mjs');
  assert.ok(existsSync(path.join(cliHome, 'node_modules', '@bizcity', 'cli', 'templates', 'app', 'main.mjs')), 'gói CLI mang mẫu app');
  dbUrl = await csdlTrong('oc_t_ob01r2_init');
  port = await freePort();
  role = tenCsdl('ob01r2_rt');
});
after(() => { if (HOME) rmSync(HOME, { recursive: true, force: true }); });

test('init: khoá mới mỗi lần, không in ra, quyền 600; thư mục có tệp ⇒ từ chối', { skip, timeout: 120_000 }, async () => {
  const a = await init(path.join(HOME, 'k1'));
  const b = await init(path.join(HOME, 'k2'));
  assert.equal(a.status, 0, a.out); assert.equal(b.status, 0, b.out);
  const ea = envOf(path.join(HOME, 'k1')), eb = envOf(path.join(HOME, 'k2'));
  for (const k of ['JWT_SECRET', 'BIZCITY_SECRETS_KEY']) {
    assert.ok(ea[k] && ea[k].length >= 64, `${k} sinh đủ dài`);
    assert.notEqual(ea[k], eb[k], `${k} khác nhau giữa hai lần init`);
    assert.ok(!/dev-secret|change|example/i.test(ea[k]), `${k} không phải khoá mặc định`);
  }
  assert.equal(ea.DATABASE_URL, undefined, 'không có DATABASE_URL khi môi trường không đặt');
  // [2026-12-30 08:25 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — a second generated password for the runtime login; without DATABASE_URL, .env.run keeps DB_SET_ROLE (the earlier way) and says how to switch
  assert.match(ea.APP_RUNTIME_PASSWORD ?? '', /^[0-9a-f]{48}$/, 'APP_RUNTIME_PASSWORD: 48 hex');
  assert.notEqual(ea.APP_RUNTIME_PASSWORD, eb.APP_RUNTIME_PASSWORD);
  const run1 = readFileSync(path.join(HOME, 'k1', '.env.run'), 'utf8');
  assert.match(run1, /^DB_SET_ROLE=k1_runtime$/m);
  assert.doesNotMatch(run1, /^DATABASE_URL=/m);
  assert.equal(a.res.data.runtimeLogin, false);
  assert.equal(a.res.data.databaseUrl, false);
  assert.ok(a.res.data.next.some((c) => c.includes('set DATABASE_URL')), 'nhắc đặt DATABASE_URL');
  if (!WIN) for (const f of ['.env', '.env.run']) assert.equal(statSync(path.join(HOME, 'k1', f)).mode & 0o777, 0o600, `${f} quyền 600`);
  const gi = readFileSync(path.join(HOME, 'k1', '.gitignore'), 'utf8');
  for (const l of ['.env', '.env.run', '.owner-signin.txt', 'node_modules/']) assert.ok(gi.split(/\r?\n/).includes(l), `.gitignore có ${l}`);
  // thư mục có tệp ⇒ thoát 1, không đổi gì
  const before = readFileSync(path.join(HOME, 'k1', '.env'), 'utf8');
  const again = await init(path.join(HOME, 'k1'));
  assert.equal(again.status, 1, again.out);
  assert.equal(again.res.error.code, 'CLI_INIT_NOT_EMPTY');
  assert.equal(readFileSync(path.join(HOME, 'k1', '.env'), 'utf8'), before, '.env không bị ghi đè');
  mkdirSync(path.join(HOME, 'k3')); writeFileSync(path.join(HOME, 'k3', 'note.txt'), 'x');
  const k3 = await init(path.join(HOME, 'k3'));
  assert.equal(k3.status, 1); assert.equal(k3.res.error.code, 'CLI_INIT_NOT_EMPTY');
  assert.ok(!existsSync(path.join(HOME, 'k3', '.env')));
  for (const s of [ea.JWT_SECRET, ea.BIZCITY_SECRETS_KEY, ea.APP_RUNTIME_PASSWORD, eb.JWT_SECRET, eb.BIZCITY_SECRETS_KEY, eb.APP_RUNTIME_PASSWORD]) assert.ok(!outputs.some((o) => o.includes(s)), 'khoá không xuất hiện ở đầu ra');
});

test('init → các lệnh in ra → chủ đăng nhập → tạo + đọc hello.note (Postgres thật, gói đã đóng, ngoài kho)', { skip, timeout: 900_000 }, async () => {
  const app = path.join(HOME, 'my-app');
  const t0 = performance.now();
  const r = await init(app, ['--core-from', REL, '--runtime-role', role, '--port', String(port)], cleanEnv({ DATABASE_URL: dbUrl }));
  assert.equal(r.status, 0, r.out);
  assert.equal(r.res.data.databaseUrl, true);
  assert.ok(!r.out.includes(dbUrl), 'DATABASE_URL không in ra');
  const pkg = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  assert.match(pkg.dependencies['@bizcity/server'], new RegExp(`^file:.*bizcity-server-${VER}\\.tgz$`), 'gói lõi trỏ về --core-from, cùng phiên bản CLI');
  const secrets = envOf(app);
  // [2026-12-30 08:25 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — .env.run: the runtime login (user = runtime role, its own password, same host / database), no DB_SET_ROLE
  const runEnv = readFileSync(path.join(app, '.env.run'), 'utf8');
  const rtUrl = new URL(/^DATABASE_URL=(.+)$/m.exec(runEnv)?.[1] ?? 'x:');
  assert.equal(rtUrl.username, role, '.env.run logs in as the runtime role');
  assert.equal(rtUrl.password, secrets.APP_RUNTIME_PASSWORD, 'with the password migrate gives it');
  assert.equal(rtUrl.pathname, new URL(dbUrl).pathname, 'same database');
  // [2026-12-31 02:16 AM Johnny Chu - Chu Hoàng Anh] OB-L2 QS-EXPORTED-OWNER — DB_SET_ROLE = the runtime role next to its login (SET ROLE to itself: no change)
  assert.match(runEnv, new RegExp(`^DB_SET_ROLE=${role}$`, 'm'));
  assert.equal(r.res.data.runtimeLogin, true);
  // mẫu chép nguyên: mọi tệp của mẫu (trừ package.json đã ghim lõi, .gitignore đã thêm dòng) trùng byte với templates/tarball-app
  for (const f of ['main.mjs', 'ops.mjs', 'modules.mjs', 'README.md', 'migrations/0101_hello_note.sql', 'modules/hello/module.mjs']) assert.equal(readFileSync(path.join(app, f), 'utf8'), readFileSync(path.join(REPO, 'templates', 'tarball-app', f), 'utf8'), `${f} chép nguyên`);

  // chạy ĐÚNG các lệnh init in ra (bỏ `cd`, chú thích); tiến trình con không mang biến nào của máy test
  let server;
  const env = cleanEnv();
  for (const cmd of r.res.data.next) {
    if (cmd.startsWith('cd ') || cmd.startsWith('#')) continue;
    const [exe, ...args] = cmd.split(' ');
    if (exe === 'npm') { keep(await run(NPM, [...args, ...NPM_FLAGS], { cwd: app, env, encoding: 'utf8', shell: WIN, timeout: 600_000 })); continue; }
    assert.equal(exe, 'node', `lệnh lạ: ${cmd}`);
    if (args.at(-1) === 'main.mjs') {
      const envFile = path.join(app, '.env');
      // [2026-12-31 01:50 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-305 cổng 0 — app init (mẫu tarball-app) trên lõi hiện tại: PORT=0, cổng đọc từ dòng READY (#1292), không còn chọn cổng trước; .env của app đặt PORT=0 trước khi chạy đúng lệnh init in ra
      const s = await startOnPortZero((p) => {
        writeFileSync(envFile, readFileSync(envFile, 'utf8').replace(/^PORT=.*$/m, `PORT=${p}`));
        return spawn(process.execPath, args, { cwd: app, env, stdio: ['ignore', 'pipe', 'pipe'] });
      }, { ready: /READY /, label: 'ob01 init app', timeoutMs: 60_000 });
      assert.ok(s.port, `the READY line carries the bound address:\n${s.out()}`);
      server = s.child; port = s.port;
      const log = s.out();
      assert.match(log, /READY /, `server không READY:\n${log}`);
      outputs.push(log);
      assert.match(log, /READY READY\b/, `separate runtime login ⇒ state READY, not DEGRADED:\n${log}`);
      continue;
    }
    const step = await run(process.execPath, args, { cwd: app, env, encoding: 'utf8', timeout: 300_000 }).catch((e) => e);
    keep(step);
    assert.ok(!step.code, `${cmd} lỗi:\n${step.stdout}${step.stderr}`);
  }
  assert.ok(server, 'init in lệnh start');
  try {
    const signin = Object.fromEntries(readFileSync(path.join(app, '.owner-signin.txt'), 'utf8').split(/\r?\n/).filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const base = `http://127.0.0.1:${port}`;
    const call = async (method, p, body, token, idem) => {
      const res = await fetch(`${base}${p}`, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(idem ? { 'idempotency-key': idem } : {}) }, body: body ? JSON.stringify(body) : undefined });
      const text = await res.text(); outputs.push(text);
      return { status: res.status, body: text ? JSON.parse(text) : null };
    };
    const login1 = await call('POST', '/api/v1/auth/login', { tenantCode: signin.tenant, email: signin.email, password: signin.password, refreshTransport: 'body' });
    assert.equal(login1.status, 200, JSON.stringify(login1.body));
    const tok1 = login1.body.data?.accessToken ?? login1.body.accessToken;
    const newPassword = `Ob01r2-${Math.random().toString(36).slice(2)}-Mk!9`;
    const ch = await call('POST', '/api/v1/auth/change-password', { currentPassword: signin.password, newPassword }, tok1);
    assert.equal(ch.status, 200, JSON.stringify(ch.body));
    const login2 = await call('POST', '/api/v1/auth/login', { tenantCode: signin.tenant, email: signin.email, password: newPassword, refreshTransport: 'body' });
    assert.equal(login2.status, 200, JSON.stringify(login2.body));
    const tok = login2.body.data?.accessToken ?? login2.body.accessToken;
    const created = await call('POST', '/api/v1/hello/notes', { title: 'first note', body: 'from bizcity init' }, tok, `ob01r2-${Date.now()}`);
    assert.ok(created.status === 200 || created.status === 201, JSON.stringify(created.body));
    const ms = performance.now() - t0;
    const listed = await call('GET', '/api/v1/hello/notes', null, tok);
    assert.equal(listed.status, 200, JSON.stringify(listed.body));
    assert.ok(JSON.stringify(listed.body).includes('first note'), 'đọc lại được bản ghi vừa tạo');
    // [2026-12-30 08:25 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — J01-style: health role = pass
    const ready = await call('GET', '/api/v1/system/health/ready');
    const rd = ready.body?.data ?? ready.body;
    assert.equal(ready.status, 200, JSON.stringify(ready.body));
    assert.equal(rd.checks?.role, 'pass', JSON.stringify(rd));
    const noAuth = await call('GET', '/api/v1/hello/notes');
    assert.equal(noAuth.status, 401, 'không vé ⇒ 401');
    console.log(`OB01-R2 wall time init → first authenticated CRUD: ${(ms / 1000).toFixed(1)} s (includes npm install from local tarballs)`);
  } finally {
    server.kill();
  }
  for (const k of ['JWT_SECRET', 'BIZCITY_SECRETS_KEY', 'APP_RUNTIME_PASSWORD']) assert.ok(!outputs.some((o) => o.includes(secrets[k])), `${k} không xuất hiện ở đầu ra init / npm / ops / server / HTTP`);
});
