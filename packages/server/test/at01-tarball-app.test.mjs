// [2026-12-07 12:20 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — app NGOÀI monorepo, chỉ manifest + module, lõi cài từ tarball phát hành, không vendor lõi.
//   Chạy thật từ đầu tới cuối: đóng gói lõi hiện tại (tools/dong-goi.mjs --goc file:), chép template sang thư mục tạm của hệ điều hành (ngoài repo),
//   `pnpm install --offline --ignore-workspace` (chỉ kho pnpm cục bộ, không mạng), rồi trên CSDL TRỐNG: thao tác thiếu cấu hình ⇒ dừng, nêu biến;
//   migrate ⇒ lõi + migration app; start production trước khi cài module ⇒ từ chối; installModules ⇒ ghi sổ; start ⇒ action của module trả lời; cài lại ⇒ unchanged.
//   Không vendor: không tệp nào của app ra khỏi thư mục app, @bizcity/* nằm trong node_modules của app (không trỏ về repo), app chỉ import server + module-sdk.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs';
// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] L-305 — app thật trên cổng trống: thử lại khi cổng bị giành (EADDRINUSE trước READY), có dòng log mỗi lần
import { startOnPortZero } from '../../platform/test/_port-retry.mjs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app'); // [2026-12-16 01:00 PM Johnny Chu - Chu Hoàng Anh] UIU-08 — test của monorepo dời ra khỏi mẫu: chép mẫu sang repo riêng không mang theo test chỉ chạy trong monorepo
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const win = process.platform === 'win32';
const within = (p, base) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };

test('AT-01 app ngoài monorepo trên tarball: cài offline, migrate, cài module, chạy production; không vendor lõi', { skip, timeout: 900_000 }, async () => {
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-at01-')));
  assert.ok(!within(tmp, REPO), 'thư mục thử phải nằm ngoài repo');
  const tgz = path.join(tmp, 'tgz');
  const goc = `file:${tgz.split(path.sep).join('/')}/`;
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, tgz, '--goc', goc], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `đóng gói lõi hỏng: ${(pack.stdout + pack.stderr).slice(-1500)}`);

  // ── app: chép template (bỏ test/), đổi phụ thuộc sang tệp tarball vừa đóng
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !within(src, HERE) && !src.split(path.sep).includes('node_modules') });
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  // [2026-12-10 08:21 PM Johnny Chu - Chu Hoàng Anh] DK-080 D4 — lõi: chỉ server + module-sdk; cộng bốn thư viện dùng chung (peer của lõi, app cấp một bản)
  assert.deepEqual(Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/')).sort(), ['@bizcity/module-sdk', '@bizcity/server'], 'app chỉ khai server + module-sdk của lõi');
  assert.deepEqual(Object.keys(pj.dependencies).filter((d) => !d.startsWith('@bizcity/')).sort(), ['fastify', 'kysely', 'pg', 'zod'], 'app khai bốn thư viện dùng chung (peer của lõi)');
  // [2026-12-10 08:21 PM Johnny Chu - Chu Hoàng Anh] DK-080 D4 — chỉ gói lõi trỏ sang tarball; fastify / kysely / zod / pg là peer, app khai bản thật
  for (const k of Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/'))) pj.dependencies[k] = `${goc}${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  // [2026-12-28 05:03 PM Johnny Chu - Chu Hoàng Anh] LF-01 — mẫu khai @bizcity/cli (devDependencies) cho bước `pnpm run doctor` của đường Lean preview; trỏ cùng tarball vừa đóng
  assert.deepEqual(Object.keys(pj.devDependencies ?? {}), ['@bizcity/cli'], 'mẫu chỉ khai @bizcity/cli ở devDependencies');
  pj.devDependencies['@bizcity/cli'] = `${goc}bizcity-cli-${VER}.tgz`;
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));
  const inst = spawnSync('pnpm', ['install', '--offline', '--ignore-workspace', '--reporter=append-only'], { cwd: app, encoding: 'utf8', timeout: 400_000, shell: win });
  assert.equal(inst.status, 0, `pnpm install --offline hỏng (kho pnpm cục bộ thiếu gói?): ${(inst.stdout + inst.stderr).slice(-1500)}`);

  // ── không vendor lõi
  const files = walk(app);
  for (const f of files) {
    const s = readFileSync(f, 'utf8');
    assert.doesNotMatch(s, /\.\.\/\.\.\/|packages\/(platform|server|module-sdk)\//, `${path.relative(app, f)} trỏ ra ngoài app / vào mã lõi`);
    // [2026-12-28 06:52 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — luật import chỉ cho mã của app; README được nêu ví dụ người gọi ngoài (SDK khách)
    // [2026-12-31 05:10 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — cả import động; đường con của hai mặt tiền (vd @bizcity/server/org-units, @bizcity/module-sdk/artifacts) vẫn là mặt tiền
    if (/\.(mjs|js|cjs|ts)$/.test(f)) for (const m of s.matchAll(/(?:from |import\()'(@bizcity\/[^']+)'/g)) assert.ok(['@bizcity/server', '@bizcity/module-sdk'].includes(m[1].split('/').slice(0, 2).join('/')), `${path.relative(app, f)} import ${m[1]} — app chỉ dùng mặt tiền server + module-sdk`);
  }
  for (const k of ['server', 'module-sdk']) {
    const real = realpathSync(path.join(app, 'node_modules', '@bizcity', k));
    assert.ok(within(real, app) && !within(real, REPO), `@bizcity/${k} phải được cài vào app (đang ở ${real})`);
  }
  const mainLines = readFileSync(path.join(app, 'main.mjs'), 'utf8').split('\n').filter((l) => l.trim() && !l.trim().startsWith('//'));
  assert.ok(mainLines.length <= 30, `main.mjs ${mainLines.length} dòng mã (đích ≤ 30)`);

  // ── chạy trên CSDL trống
  const url = await csdlTrong('oc_t_at01_tarball');
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'production', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'at01-'.padEnd(48, 'x') };
  delete env.DB_SET_ROLE;
  const op = (args, extra = {}) => spawnSync(process.execPath, ['ops.mjs', ...args], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 300_000 });

  const noJwt = op(['migrate'], { JWT_SECRET: '' });
  assert.notEqual(noJwt.status, 0);
  // [2026-12-10 09:17 PM Johnny Chu - Chu Hoàng Anh] L-182 — env lõi nạp lười: một dòng UAR_CONFIG_MISSING nêu tên biến, không vết ngăn xếp
  assert.match(noJwt.stderr, /^UAR_CONFIG_MISSING: core configuration is invalid .*JWT_SECRET/m, noJwt.stderr.slice(-800));
  assert.doesNotMatch(noJwt.stderr, /\n\s+at |EnvError/, noJwt.stderr.slice(-800));

  // [2026-12-28 06:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — bootstrap không bao giờ migrate: CSDL trống ⇒ dừng UAR_SCHEMA_PENDING, không tạo đơn vị / tệp đăng nhập
  const early = op(['bootstrap']);
  assert.equal(early.status, 1, early.stdout + early.stderr);
  assert.match(early.stderr, /^UAR_SCHEMA_PENDING: \d+ migration\(s\) not applied/m, early.stderr.slice(-800));
  assert.ok(!existsSync(path.join(app, '.owner-signin.txt')), 'chưa migrate ⇒ không có tệp đăng nhập');
  // [2026-12-29 11:42 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — tenant add / user add cũng dừng khi còn migration chưa áp, không ghi gì
  for (const args of [['tenant', 'add', 'ops-b'], ['user', 'add', 'main', 'viewer@main.local', '--role', 'viewer']]) {
    const e = op(args);
    assert.equal(e.status, 1, e.stdout + e.stderr);
    assert.match(e.stderr, /^UAR_SCHEMA_PENDING: \d+ migration\(s\) not applied/m, e.stderr.slice(-800));
  }

  const mig = op(['migrate']);
  assert.equal(mig.status, 0, mig.stdout + mig.stderr);
  assert.ok(Number(/APPLIED (\d+)/.exec(mig.stdout)?.[1]) > 1, `migrate áp lõi + app: ${mig.stdout}`);

  const start = async (extra = {}) => { // [2026-12-28 05:03 PM Johnny Chu - Chu Hoàng Anh] LF-01 — thêm biến môi trường cho lượt chạy bằng vai runtime
    // [2026-12-31 01:50 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-305 cổng 0 — app mẫu trên lõi hiện tại: PORT=0, cổng đọc từ dòng READY (#1292), không còn chọn cổng trước
    return startOnPortZero((port) => spawn(process.execPath, ['main.mjs'], { cwd: app, env: { ...env, ...extra, PORT: String(port) } }), { label: 'at01 app' });
  };
  const refused = await start();
  const code = await Promise.race([refused.done, new Promise((ok) => setTimeout(() => ok('still running'), 30_000))]);
  if (code === 'still running') { refused.child.kill(); await refused.done; }
  assert.ok(code !== 0 && code !== 'still running', `start trước khi cài module phải dừng (được: ${code}): ${refused.out().slice(-800)}`);
  assert.match(refused.out(), /UAR_MODULE_NOT_INSTALLED/);

  const i1 = op(['install']);
  assert.equal(i1.status, 0, i1.stdout + i1.stderr);
  assert.deepEqual(JSON.parse(/INSTALLED (.*)/.exec(i1.stdout)[1]), { installed: ['hello'], unchanged: [] });

  const s = await start();
  try {
    assert.match(s.out(), /READY/, s.out().slice(-1200));
    const ping = await fetch(`http://127.0.0.1:${s.port}/api/v1/hello/ping`);
    assert.equal(ping.status, 200);
    assert.deepEqual((await ping.json()).data ?? null, { ok: true, module: 'hello' });
    const ready = await (await fetch(`http://127.0.0.1:${s.port}/api/v1/system/health/ready`)).json().then((b) => b.data ?? b.error?.details);
    for (const k of ['database', 'schema', 'modules']) assert.equal(ready.checks[k], 'pass', `readiness ${k}: ${JSON.stringify(ready)}`);
    // ready.checks.role: CSDL thử đăng nhập bằng superuser ⇒ production báo fail (AT-17) — không so ở đây
  } finally { s.child.kill(); await s.done; }

  const i2 = op(['install']);
  assert.deepEqual(JSON.parse(/INSTALLED (.*)/.exec(i2.stdout)[1]), { installed: [], unchanged: ['hello'] }, 'cài lại cùng mã ⇒ unchanged');

  // [2026-12-28 05:03 PM Johnny Chu - Chu Hoàng Anh] LF-01 — bước cuối của đường Lean preview (README của mẫu): migrate tạo vai runtime (APP_RUNTIME_ROLE),
  //   `pnpm run doctor` (CLI cài từ tarball, cùng bản lõi) không có dòng ✗, start bằng vai đó (DB_SET_ROLE) ⇒ readiness 200, vai không còn fail.
  const RT = 'oc_at01_runtime';
  const m2 = op(['migrate'], { APP_RUNTIME_ROLE: RT });
  assert.equal(m2.status, 0, m2.stdout + m2.stderr);
  // [2026-12-28 06:14 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-02 — bootstrap trên CSDL chưa có đơn vị: đơn vị đầu tiên main + chủ owner@main.local, mật khẩu tạm vào .owner-signin.txt;
  //   chạy bằng vai đăng nhập dù DB_SET_ROLE đặt; lần hai chỉ báo đã có chủ, không đổi tệp
  const b1 = op(['bootstrap'], { DB_SET_ROLE: RT });
  assert.equal(b1.status, 0, b1.stdout + b1.stderr);
  assert.match(b1.stdout, /^OWNER created for tenant main: owner@main\.local/m, b1.stdout);
  const signin = readFileSync(path.join(app, '.owner-signin.txt'), 'utf8');
  assert.match(signin, /^tenant=main$/m); assert.match(signin, /^email=owner@main\.local$/m); assert.match(signin, /^password=\S{12,}$/m); assert.match(signin, /^must_change_password=true$/m);
  assert.ok(!b1.stdout.includes(/^password=(.*)$/m.exec(signin)[1]), 'mật khẩu không in ra màn hình');
  const b2 = op(['bootstrap'], { DB_SET_ROLE: RT });
  assert.equal(b2.status, 0, b2.stdout + b2.stderr);
  assert.match(b2.stdout, /^OWNER exists for tenant main/m);
  assert.equal(readFileSync(path.join(app, '.owner-signin.txt'), 'utf8'), signin, 'lần hai không ghi lại tệp');
  assert.match(readFileSync(path.join(app, '.gitignore'), 'utf8'), /^\.owner-signin\.txt$/m, 'tệp đăng nhập nằm ngoài git');
  // [2026-12-29 11:42 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — một CSDL nhiều đơn vị (OB-L0 2026-12-29 Q1–Q3): tenant add ⇒ đơn vị thứ hai + chủ của nó; lần hai ⇒ từ chối; user add ⇒ viewer (documents:read);
  //   owner / admin ⇒ từ chối; mật khẩu chỉ nằm trong tệp riêng (0600 nơi hệ điều hành hỗ trợ), không in ra màn hình; tệp nằm ngoài git
  const t1 = op(['tenant', 'add', 'ops-b', '--name', 'Tenant B'], { DB_SET_ROLE: RT });
  assert.equal(t1.status, 0, t1.stdout + t1.stderr);
  assert.match(t1.stdout, /^TENANT ops-b added; OWNER owner@ops-b\.local — password in \.owner-signin-ops-b\.txt/m, t1.stdout);
  const tFile = path.join(app, '.owner-signin-ops-b.txt');
  const tSign = readFileSync(tFile, 'utf8');
  assert.match(tSign, /^tenant=ops-b$/m); assert.match(tSign, /^must_change_password=true$/m);
  assert.ok(!(t1.stdout + t1.stderr).includes(/^password=(.*)$/m.exec(tSign)[1]), 'mật khẩu chủ B không in ra màn hình');
  if (!win) assert.equal(statSync(tFile).mode & 0o777, 0o600);
  const t2 = op(['tenant', 'add', 'ops-b'], { DB_SET_ROLE: RT });
  assert.equal(t2.status, 1, t2.stdout + t2.stderr);
  assert.match(t2.stderr, /^CONFLICT: /m, t2.stderr);
  const u1 = op(['user', 'add', 'main', 'viewer@main.local', '--role', 'viewer'], { DB_SET_ROLE: RT });
  assert.equal(u1.status, 0, u1.stdout + u1.stderr);
  assert.match(u1.stdout, /^USER viewer@main\.local \(viewer\) added to tenant main/m, u1.stdout);
  const uSign = readFileSync(path.join(app, '.user-signin-main-viewer@main.local.txt'), 'utf8');
  assert.ok(!(u1.stdout + u1.stderr).includes(/^password=(.*)$/m.exec(uSign)[1]), 'mật khẩu viewer không in ra màn hình');
  for (const role of ['owner', 'admin']) {
    const no = op(['user', 'add', 'main', `${role}2@main.local`, '--role', role], { DB_SET_ROLE: RT });
    assert.equal(no.status, 1, no.stdout + no.stderr);
    assert.match(no.stderr, /^VALIDATION_ERROR: /m, no.stderr);
  }
  const gi = readFileSync(path.join(app, '.gitignore'), 'utf8');
  assert.match(gi, /^\.owner-signin-\*\.txt$/m); assert.match(gi, /^\.user-signin-\*\.txt$/m);
  const doc = spawnSync('pnpm', ['run', '--silent', 'doctor', '--json'], { cwd: app, env: { ...env, DB_SET_ROLE: RT }, encoding: 'utf8', timeout: 300_000, shell: win });
  const rep = JSON.parse(doc.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? 'null');
  assert.equal(doc.status, 0, `doctor: ${(doc.stdout + doc.stderr).slice(-1500)}`);
  assert.equal(rep?.ok, true, JSON.stringify(rep));
  const byId = Object.fromEntries(rep.data.checks.map((c) => [c.id, c.status]));
  for (const k of ['node', 'core', 'env', 'app', 'db', 'role', 'migrations', 'modules']) assert.equal(byId[k], 'pass', `doctor ${k}: ${JSON.stringify(rep.data.checks.find((c) => c.id === k))}`);
  assert.equal(rep.data.summary.fail, 0, JSON.stringify(rep.data.summary));
  const s2 = await start({ DB_SET_ROLE: RT });
  try {
    assert.match(s2.out(), /READY/, s2.out().slice(-1200));
    const r = await fetch(`http://127.0.0.1:${s2.port}/api/v1/system/health/ready`);
    const body = await r.json();
    assert.equal(r.status, 200, JSON.stringify(body));
    for (const k of ['database', 'schema', 'modules']) assert.equal(body.data.checks[k], 'pass', JSON.stringify(body.data));
    assert.doesNotMatch(String(body.data.checks.role), /^fail/, `vai runtime: ${body.data.checks.role}`); // login vẫn là superuser của CSDL thử ⇒ warn, không fail
    assert.equal((await fetch(`http://127.0.0.1:${s2.port}/api/v1/hello/ping`)).status, 200);
    // [2026-12-28 06:45 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04a — đăng nhập qua HTTP bằng tài khoản trong .owner-signin.txt: mật khẩu tạm chỉ cho đổi mật khẩu;
    //   đổi xong ⇒ route cần quyền (GET /api/v1/modules) 200; đăng xuất ⇒ vé cũ 401
    const base = `http://127.0.0.1:${s2.port}/api/v1`;
    const kv = Object.fromEntries(signin.split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));
    const post = (p, body, token) => fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: JSON.stringify(body) });
    const get = (p, token) => fetch(base + p, { headers: token ? { authorization: `Bearer ${token}` } : {} });
    const l1 = await post('/auth/login', { tenantCode: kv.tenant, email: kv.email, password: kv.password });
    const l1b = await l1.json();
    assert.equal(l1.status, 200, JSON.stringify(l1b));
    assert.equal(l1b.data.mustChangePassword, true);
    assert.equal((await get('/modules')).status, 401, 'không vé ⇒ 401');
    assert.notEqual((await get('/modules', l1b.data.accessToken)).status, 200, 'mật khẩu tạm ⇒ chưa gọi được route khác');
    const newPw = 'Lean-preview-owner-2026!';
    const ch = await post('/auth/change-password', { currentPassword: kv.password, newPassword: newPw }, l1b.data.accessToken);
    const chb = await ch.json();
    assert.equal(ch.status, 200, JSON.stringify(chb));
    const tok = chb.data.accessToken;
    const mods = await get('/modules', tok);
    const modsb = await mods.json();
    assert.equal(mods.status, 200, JSON.stringify(modsb));
    assert.ok(modsb.data.modules.some((x) => x.key === 'hello'), JSON.stringify(modsb.data));
    assert.equal((await post('/auth/logout', {}, tok)).status, 200);
    assert.equal((await get('/modules', tok)).status, 401, 'vé sau đăng xuất');
    const l2 = await post('/auth/login', { tenantCode: kv.tenant, email: kv.email, password: newPw });
    assert.equal(l2.status, 200, 'mật khẩu mới đăng nhập được');
    assert.equal((await l2.json()).data.mustChangePassword, false);
    // [2026-12-28 06:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04b — người gọi ngoài bằng SDK OB07 (examples/lean-client/run.mjs, tiến trình riêng): đăng nhập, tạo 3 ghi chú
    //   với Idempotency-Key (gửi lại ⇒ cùng dòng), phân trang 2 dòng / trang, đọc hết, đăng xuất ⇒ 401
    const cli = spawnSync(process.execPath, [path.join(REPO, 'examples', 'lean-client', 'run.mjs')], { encoding: 'utf8', timeout: 120_000,
      env: { ...process.env, BASE: `http://127.0.0.1:${s2.port}`, TENANT: kv.tenant, EMAIL: kv.email, PASSWORD: newPw, RUN_TAG: 'at01' } });
    assert.equal(cli.status, 0, cli.stdout + cli.stderr);
    const sum = JSON.parse(cli.stdout.trim().split('\n').pop());
    assert.equal(sum.signedIn, true);
    assert.equal(sum.created.length, 3);
    assert.equal(sum.resendSameId, true, 'cùng Idempotency-Key ⇒ cùng dòng');
    assert.ok(sum.pages.length >= 2 && sum.pages.every((n) => n <= 2), `phân trang: ${JSON.stringify(sum.pages)}`);
    assert.equal(sum.pages.reduce((a, n) => a + n, 0), 3);
    assert.equal(sum.all, 3);
    assert.match(sum.afterLogout, /^401 /);
    // [2026-12-28 06:03 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-01b — mẫu bật openapi ⇒ cài Lean mặc định có tài liệu OpenAPI 3.1 cho khách
    const oa = await fetch(`http://127.0.0.1:${s2.port}/api/v1/openapi.json`);
    assert.equal(oa.status, 200);
    assert.equal((await oa.json()).openapi, '3.1.0');
    // [2026-12-28 11:16 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — mẫu bật console: trang /console/ phục vụ từ gói @bizcity/server (không CDN), hello.note có màn ⇒ nút Records mở được
    // [2026-12-28 11:47 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — chủ 2026-12-28: console chỉ cho vai cao nhất; khách nhận 404 như console tắt, đăng nhập ở /signin/ trung tính
    const B = `http://127.0.0.1:${s2.port}`;
    for (const u of ['/console/', '/console/web-shell/components.js']) assert.equal((await fetch(B + u)).status, 404, `khách: ${u} ⇒ 404`);
    assert.equal((await fetch(`${B}/signin/`)).status, 200, 'trang đăng nhập trung tính');
    const tk = (await (await fetch(`http://127.0.0.1:${s2.port}/api/v1/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ tenantCode: kv.tenant, email: kv.email, password: newPw }) })).json()).data.accessToken;
    const nx = await fetch(`${B}/api/v1/signin/next`, { method: 'POST', headers: { authorization: `Bearer ${tk}` } });
    assert.equal((await nx.json()).data.next, '/console/', 'chủ được đưa vào console');
    const cookie = nx.headers.getSetCookie().find((c) => c.startsWith('bizcity_console=')).split(';')[0];
    const page = await fetch(`${B}/console/`, { headers: { cookie } });
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<script type="importmap">/);
    assert.equal((await fetch(`${B}/console/web-shell/components.js`, { headers: { cookie } })).status, 200, 'web-shell đi trong gói server');
    // [2026-12-30 11:49 PM Johnny Chu - Chu Hoàng Anh] OB-L4 J02-NEG — chủ 2026-12-28 Q3: console + Bàn soi chỉ cho vai cao nhất. Viewer đã đăng nhập (documents:read):
    //   /signin/next không cấp vé console (next null, cookie bị xoá), /console/ ⇒ 404 như console tắt (kể cả với Bearer), Bàn soi bị từ chối
    const vPw0 = /^password=(.*)$/m.exec(uSign)[1];
    const vl1 = await (await post('/auth/login', { tenantCode: 'main', email: 'viewer@main.local', password: vPw0 })).json();
    assert.equal(vl1.data?.mustChangePassword, true, JSON.stringify(vl1).slice(0, 300));
    const vPw = 'Lean-preview-viewer-2026!';
    const vch = await post('/auth/change-password', { currentPassword: vPw0, newPassword: vPw }, vl1.data.accessToken);
    assert.equal(vch.status, 200, JSON.stringify(await vch.clone().json()).slice(0, 300));
    const vtk = (await (await post('/auth/login', { tenantCode: 'main', email: 'viewer@main.local', password: vPw })).json()).data.accessToken;
    assert.equal((await get('/hello/notes?limit=1', vtk)).status, 200, 'viewer đọc được dữ liệu (vé đầy đủ)');
    const vnx = await fetch(`${B}/api/v1/signin/next`, { method: 'POST', headers: { authorization: `Bearer ${vtk}` } });
    assert.equal(vnx.status, 200);
    assert.equal((await vnx.json()).data.next, null, 'viewer: không được đưa vào console');
    const vck = vnx.headers.getSetCookie().filter((c) => c.startsWith('bizcity_console='));
    assert.ok(vck.every((c) => /^bizcity_console=;/.test(c) && /Max-Age=0/.test(c)), 'viewer: không có vé console, chỉ có lệnh xoá: ' + vck.join(' | '));
    for (const u of ['/console/', '/console/app.mjs', '/console/web-shell/components.js']) assert.equal((await fetch(B + u, { headers: { authorization: `Bearer ${vtk}` } })).status, 404, `viewer: ${u} ⇒ 404`);
    assert.equal((await fetch(`${B}/console/`, { headers: { authorization: `Bearer ${vtk}`, cookie: 'bizcity_console=forged.value' } })).status, 404, 'viewer: vé giả ⇒ 404');
    const vins = await get('/system/inspect/traces', vtk);
    assert.ok([403, 404].includes(vins.status), `viewer: Bàn soi bị từ chối (${vins.status})`);
    const ins = await (await fetch(`${B}/api/v1/system/inspect/traces`, { headers: { authorization: `Bearer ${tk}` } })).json();
    assert.equal(typeof ins.data?.enabled, 'boolean', 'Bàn soi gắn sẵn cho chủ: ' + JSON.stringify(ins).slice(0, 200));
    // [2026-12-31 02:28 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 secret — hello.note.secret is sensitive: the owner reads it, the viewer (documents:read only) reads it masked and cannot write it,
    //   a key with hello:write (documents:write) reads and writes it — what the README says
    const SECRET = 'door code 4711-J05-protected';
    const withIdem = (h) => ({ ...h, 'content-type': 'application/json', 'idempotency-key': `at01-j05-${Math.random()}` });
    const mk = await fetch(`${base}/hello/notes`, { method: 'POST', headers: withIdem({ authorization: `Bearer ${tk}` }), body: JSON.stringify({ title: 'J05 protected', secret: SECRET }) });
    assert.equal(mk.status, 200, await mk.clone().text());
    const nid = (await mk.json()).data.id;
    assert.equal((await (await get(`/hello/notes/${nid}`, tk)).json()).data.secret, SECRET, 'the owner reads the protected field');
    const vGet = await (await get(`/hello/notes/${nid}`, vtk)).json();
    assert.ok(vGet.data && vGet.data.secret !== SECRET && !JSON.stringify(vGet).includes(SECRET), 'viewer: the protected field is masked: ' + JSON.stringify(vGet).slice(0, 300));
    const vList = await (await get('/hello/notes?limit=50', vtk)).text();
    assert.ok(!vList.includes(SECRET), 'viewer: the list never carries the value');
    const vW = await fetch(`${base}/hello/notes/${nid}`, { method: 'PATCH', headers: withIdem({ authorization: `Bearer ${vtk}` }), body: JSON.stringify({ secret: 'x' }) });
    assert.equal(vW.status, 403, 'viewer: writing the protected field is refused');
    const kc = await fetch(`${base}/api-keys`, { method: 'POST', headers: withIdem({ authorization: `Bearer ${tk}` }), body: JSON.stringify({ name: 'j05 hello', scopes: ['hello:write'] }) });
    assert.equal(kc.status, 201, await kc.clone().text());
    const K = { 'x-api-key': (await kc.json()).data.key };
    assert.equal((await (await fetch(`${base}/hello/notes/${nid}`, { headers: K })).json()).data.secret, SECRET, 'key with hello:write reads the protected field');
    const kW = await fetch(`${base}/hello/notes/${nid}`, { method: 'PATCH', headers: withIdem(K), body: JSON.stringify({ secret: 'rotated by a key' }) });
    assert.equal(kW.status, 200, await kW.clone().text());
    assert.equal((await (await get(`/hello/notes/${nid}`, tk)).json()).data.secret, 'rotated by a key', 'the key wrote it');
    const scr = await (await fetch(`http://127.0.0.1:${s2.port}/api/v1/meta/screens`, { headers: { authorization: `Bearer ${tk}` } })).json();
    assert.ok(scr.data.screens.some((x) => (x.entity ?? x.key) === 'hello.note'), JSON.stringify(scr).slice(0, 300));
  } finally { s2.child.kill(); await s2.done; }

  // [2026-12-28 07:46 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-05 (CER-A4) — module đóng gói thả vào app: `bizcity module pack` một module ngoài app ⇒ `bizcity module install <gói>`
  //   (production, host dẫn xuất) ⇒ modules/<khoá> + module-artifacts.lock.json; ops install / doctor / start của mẫu nạp nó qua allModules(); action của nó trả lời.
  //   Phần trên của test là "app không có gói vẫn chạy" (không có lock).
  const bz = (args, extra = {}) => spawnSync('pnpm', ['exec', 'bizcity', ...args, '--json'], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 300_000, shell: win });
  const last = (r) => { try { return JSON.parse(r.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop()); } catch { return null; } };
  const src = path.join(tmp, 'packed-src', 'greet');
  mkdirSync(src, { recursive: true });
  writeFileSync(path.join(src, 'bizcity.module.json'), JSON.stringify({ contract: 'bizcity_module@1', id: 'tarball.greet', key: 'greet', kind: 'module', version: '1.0.0', label: 'Greet',
    description: 'Packed module dropped into the Lean app (AT-01 LF-05).', owners: ['@opensilk-examples'], standard: '^1.0', requires: { capabilities: [] }, actions: ['greet.ping.get'] }, null, 2));
  writeFileSync(path.join(src, 'module.mjs'), [
    "import { readFileSync } from 'node:fs';",
    "import { fileURLToPath } from 'node:url';",
    "import { defineModule, defineAction, z } from '@bizcity/module-sdk';",
    "const manifest = JSON.parse(readFileSync(new URL('./bizcity.module.json', import.meta.url), 'utf8'));",
    "const ping = defineAction({ id: 'greet.ping.get', title: 'Greet', permission: 'public', effect: 'read', idempotency: 'natural', input: z.object({}),",
    "  output: z.object({ ok: z.boolean(), module: z.string() }), expose: { http: { method: 'GET', path: '/api/v1/greet/ping' } }, async handler() { return { ok: true, module: 'greet' }; } });",
    "export default { ...defineModule({ manifest, actions: [ping] }), dir: fileURLToPath(new URL('.', import.meta.url)) };",
    '',
  ].join('\n'));
  const packOut = path.join(tmp, 'packed-out');
  const pk = bz(['module', 'pack', src, '--out', packOut]);
  assert.equal(pk.status, 0, pk.stdout + pk.stderr);
  const mi = bz(['module', 'install', packOut, '--by', 'at01']);
  const mir = last(mi);
  assert.equal(mi.status, 0, mi.stdout + mi.stderr);
  assert.deepEqual(mir.data.installed, ['greet'], JSON.stringify(mir.data));
  assert.deepEqual(mir.data.degraded ?? [], [], 'host dẫn xuất: không thiếu năng lực');
  assert.ok(existsSync(path.join(app, 'modules', 'greet', 'module.mjs')), 'giải nén vào modules/greet');
  const lockA = JSON.parse(readFileSync(path.join(app, 'module-artifacts.lock.json'), 'utf8'));
  assert.deepEqual(lockA.modules.map((m) => [m.key, m.dir]), [['greet', 'modules/greet']]);
  const i3 = op(['install']);
  assert.equal(i3.status, 0, i3.stdout + i3.stderr);
  const r3 = JSON.parse(/INSTALLED (.*)/.exec(i3.stdout)[1]);
  assert.deepEqual({ installed: r3.installed, unchanged: [...r3.unchanged].sort() }, { installed: [], unchanged: ['greet', 'hello'] }, 'ops install của mẫu thấy cả module đóng gói');
  const doc3 = spawnSync('pnpm', ['run', '--silent', 'doctor', '--json'], { cwd: app, env: { ...env, DB_SET_ROLE: RT }, encoding: 'utf8', timeout: 300_000, shell: win });
  const rep3 = JSON.parse(doc3.stdout.trim().split('\n').filter((l) => l.startsWith('{')).pop() ?? 'null');
  const chk3 = Object.fromEntries((rep3?.data?.checks ?? []).map((c) => [c.id, c]));
  assert.equal(chk3.app?.status, 'pass', JSON.stringify(chk3.app));
  assert.match(chk3.app.message, /greet@1\.0\.0 \(packed\)/);
  assert.equal(chk3.modules?.status, 'pass', JSON.stringify(chk3.modules));
  const s3 = await start({ DB_SET_ROLE: RT });
  try {
    assert.match(s3.out(), /READY/, s3.out().slice(-1200));
    const g = await fetch(`http://127.0.0.1:${s3.port}/api/v1/greet/ping`);
    assert.equal(g.status, 200, await g.text());
    assert.equal((await fetch(`http://127.0.0.1:${s3.port}/api/v1/hello/ping`)).status, 200);
    const rd = await (await fetch(`http://127.0.0.1:${s3.port}/api/v1/system/health/ready`)).json();
    assert.equal(rd.data.checks.modules, 'pass', JSON.stringify(rd.data));
  } finally { s3.child.kill(); await s3.done; }
});
