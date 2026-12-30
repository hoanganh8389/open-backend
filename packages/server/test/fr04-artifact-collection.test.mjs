// [2026-12-29 11:01 PM Johnny Chu - Chu Hoàng Anh] OB-L1 FR04 — cổng M2A FR04 trên ĐƯỜNG ARTIFACT: app mẫu (templates/tarball-app) cài từ tarball vừa đóng,
//   ngoài repo, chạy production bằng vai runtime; chỉ HTTP. Collection hello.note: CRUD có kiểu + Idempotency-Key; đơn vị B không thấy / sửa / lưu trữ được
//   ghi chú của A (NOT_FOUND, CSDL nguyên vẹn); dữ liệu che: không vé ⇒ 401, trường body không có trong danh sách, không lộ password_hash, người dùng của A
//   không hiện với B; sai kiểu ⇒ VALIDATION_ERROR, không ghi. AT-01 đã chứng minh CRUD + idempotency trên cùng đường; tệp này thêm phần A / B và dữ liệu che.
//   Trạng thái FR04 vẫn NOT_RUN tới khi có loại bằng chứng hành trình (OB-L0).
// [2026-12-30 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 FR04 — sau #1225: đơn vị B + chủ của B qua `node ops.mjs tenant add` (bỏ dòng SQL), người dùng
//   hạn chế `viewer` (documents:read) của A qua `node ops.mjs user add`: đọc được ghi chú của A (200), tạo / sửa / lưu trữ ⇒ FORBIDDEN, không ghi gì.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] L-305 — app thật trên cổng trống: thử lại khi cổng bị giành (EADDRINUSE trước READY), có dòng log mỗi lần
import { startOnPortZero } from '../../platform/test/_port-retry.mjs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { csdlTrong, skip } from '../../platform/test/_csdl.mjs';

const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '..', '..', '..');
const TPL = path.join(REPO, 'templates', 'tarball-app');
const VER = JSON.parse(readFileSync(path.join(REPO, 'packages', 'server', 'package.json'), 'utf8')).version;
const win = process.platform === 'win32';
const within = (p, base) => { const r = path.relative(base, p); return r === '' || (!r.startsWith('..') && !path.isAbsolute(r)); };
const kvOf = (txt) => Object.fromEntries(txt.split('\n').filter((l) => l.includes('=') && !l.startsWith('#')).map((l) => [l.slice(0, l.indexOf('=')), l.slice(l.indexOf('=') + 1)]));

test('FR04 trên artifact: CRUD hello.note, đơn vị B bị chặn, dữ liệu che, sai kiểu không ghi', { skip, timeout: 900_000 }, async () => {
  // ── artifact: đóng lõi, chép mẫu ra ngoài repo, cài offline (cùng cách AT-01)
  const tmp = realpathSync(mkdtempSync(path.join(tmpdir(), 'oc-fr04-')));
  assert.ok(!within(tmp, REPO), 'thư mục thử phải nằm ngoài repo');
  const tgz = path.join(tmp, 'tgz');
  const goc = `file:${tgz.split(path.sep).join('/')}/`;
  const pack = spawnSync(process.execPath, [path.join(REPO, 'tools', 'dong-goi.mjs'), VER, tgz, '--goc', goc], { cwd: REPO, encoding: 'utf8', timeout: 400_000 });
  assert.equal(pack.status, 0, `đóng gói lõi hỏng: ${(pack.stdout + pack.stderr).slice(-1500)}`);
  const app = path.join(tmp, 'app');
  cpSync(TPL, app, { recursive: true, filter: (src) => !src.split(path.sep).includes('node_modules') && !src.split(path.sep).includes('test') });
  const pj = JSON.parse(readFileSync(path.join(app, 'package.json'), 'utf8'));
  for (const k of Object.keys(pj.dependencies).filter((d) => d.startsWith('@bizcity/'))) pj.dependencies[k] = `${goc}${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  for (const k of Object.keys(pj.devDependencies ?? {}).filter((d) => d.startsWith('@bizcity/'))) pj.devDependencies[k] = `${goc}${k.replace('@bizcity/', 'bizcity-')}-${VER}.tgz`;
  writeFileSync(path.join(app, 'package.json'), JSON.stringify(pj, null, 2));
  const inst = spawnSync('pnpm', ['install', '--offline', '--ignore-workspace', '--reporter=append-only'], { cwd: app, encoding: 'utf8', timeout: 400_000, shell: win });
  assert.equal(inst.status, 0, `pnpm install --offline hỏng: ${(inst.stdout + inst.stderr).slice(-1500)}`);
  assert.ok(within(realpathSync(path.join(app, 'node_modules', '@bizcity', 'server')), app), '@bizcity/server cài vào app, không trỏ về repo');

  // ── triển khai: migrate (tạo vai runtime) · cài module · chủ đơn vị đầu tiên
  const url = await csdlTrong('oc_t_fr04_artifact');
  const RT = 'oc_fr04_runtime';
  const env = { ...process.env, DATABASE_URL: url, NODE_ENV: 'production', OTEL_SDK_DISABLED: 'true', JWT_SECRET: 'fr04-'.padEnd(48, 'x') };
  delete env.DB_SET_ROLE;
  const op = (args, extra = {}) => spawnSync(process.execPath, ['ops.mjs', ...args], { cwd: app, env: { ...env, ...extra }, encoding: 'utf8', timeout: 300_000 });
  for (const [args, extra] of [[['migrate'], { APP_RUNTIME_ROLE: RT }], [['install'], {}], [['bootstrap'], {}]]) {
    const r = op(args, extra); assert.equal(r.status, 0, `${args[0]}: ${r.stdout}${r.stderr}`);
  }
  const signA = kvOf(readFileSync(path.join(app, '.owner-signin.txt'), 'utf8'));
  // đơn vị B + chủ của B, và người xem (viewer) của A: đường vận hành của mẫu (#1225), vai migration, mật khẩu chỉ vào tệp 0600
  const admin = new pg.Client({ connectionString: url }); await admin.connect();
  try {
    const b = op(['tenant', 'add', 'fr04-b', '--name', 'FR04 B']);
    assert.equal(b.status, 0, b.stdout + b.stderr);
    const signB = kvOf(readFileSync(path.join(app, '.owner-signin-fr04-b.txt'), 'utf8'));
    assert.equal(signB.tenant, 'fr04-b');
    const viewerEmail = 'viewer.fr04@example.test';
    const v = op(['user', 'add', signA.tenant, viewerEmail, '--role', 'viewer']);
    assert.equal(v.status, 0, v.stdout + v.stderr);
    const signV = kvOf(readFileSync(path.join(app, `.user-signin-${signA.tenant}-${viewerEmail}.txt`), 'utf8'));
    assert.deepEqual([signV.tenant, signV.email, signV.role], [signA.tenant, viewerEmail, 'viewer']);

    // ── chạy production bằng vai runtime
    // [2026-12-31 01:50 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-305 cổng 0 — app mẫu trên lõi hiện tại: PORT=0, cổng đọc từ dòng READY (#1292), không còn chọn cổng trước
    const st = await startOnPortZero((p) => spawn(process.execPath, ['main.mjs'], { cwd: app, env: { ...env, DB_SET_ROLE: RT, PORT: String(p) } }), { label: 'fr04 app' });
    const { port, child, done } = st; let out = st.out(); child.stdout.on('data', (b) => { out += b; }); child.stderr.on('data', (b) => { out += b; });
    try {
      assert.match(out, /READY/, out.slice(-1200));
      const base = `http://127.0.0.1:${port}/api/v1`;
      const call = async (method, p, { token, body, key } = {}) => {
        const r = await fetch(base + p, { method, headers: { ...(body ? { 'content-type': 'application/json' } : {}), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}) }, ...(body ? { body: JSON.stringify(body) } : {}) });
        const text = await r.text();
        return { status: r.status, text, body: text ? JSON.parse(text) : null };
      };
      const signIn = async (kv, pw) => {
        const l = await call('POST', '/auth/login', { body: { tenantCode: kv.tenant, email: kv.email, password: kv.password } });
        assert.equal(l.status, 200, l.text);
        const ch = await call('POST', '/auth/change-password', { token: l.body.data.accessToken, body: { currentPassword: kv.password, newPassword: pw } });
        assert.equal(ch.status, 200, ch.text);
        return ch.body.data.accessToken;
      };
      const tA = await signIn(signA, 'Fr04-owner-A-2026!');
      const tB = await signIn(signB, 'Fr04-owner-B-2026!');
      const tV = await signIn(signV, 'Fr04-viewer-A-2026!');

      // CRUD có kiểu của A, Idempotency-Key gửi lại ⇒ cùng dòng
      const c1 = await call('POST', '/hello/notes', { token: tA, key: 'fr04-create-a-0001', body: { title: 'Ghi chú A', body: 'nội dung riêng của A' } });
      assert.equal(c1.status, 200, c1.text);
      const idA = String(c1.body.data.id);
      const c1again = await call('POST', '/hello/notes', { token: tA, key: 'fr04-create-a-0001', body: { title: 'Ghi chú A', body: 'nội dung riêng của A' } });
      assert.equal(String(c1again.body.data.id), idA, `cùng Idempotency-Key ⇒ cùng dòng: ${c1again.text}`);
      const gA = await call('GET', `/hello/notes/${idA}`, { token: tA });
      assert.equal(gA.status, 200, gA.text);
      assert.equal(gA.body.data.body, 'nội dung riêng của A');
      const u1 = await call('PATCH', `/hello/notes/${idA}`, { token: tA, key: 'fr04-update-a-0001', body: { title: 'Ghi chú A (sửa)' } });
      assert.equal(u1.status, 200, u1.text);
      assert.equal(u1.body.data.title, 'Ghi chú A (sửa)');
      const listA = await call('GET', '/hello/notes', { token: tA });
      assert.equal(listA.status, 200, listA.text);
      assert.deepEqual(listA.body.data.data.map((x) => String(x.id)), [idA]);
      assert.equal('body' in listA.body.data.data[0], false, 'trường body (list: false) không có trong danh sách');

      // sai kiểu ⇒ VALIDATION_ERROR, không ghi
      const bad = await call('POST', '/hello/notes', { token: tA, key: 'fr04-create-bad-0001', body: { title: '' } });
      assert.equal(bad.status, 400, bad.text);
      assert.equal(bad.body.error.code, 'VALIDATION_ERROR', bad.text);

      // đơn vị B: không thấy, không đọc, không sửa, không lưu trữ ghi chú của A
      const listB = await call('GET', '/hello/notes', { token: tB });
      assert.equal(listB.status, 200, listB.text);
      assert.deepEqual(listB.body.data.data, [], 'B không thấy ghi chú của A');
      for (const [m, p, key, body] of [['GET', `/hello/notes/${idA}`], ['PATCH', `/hello/notes/${idA}`, 'fr04-update-b-0001', { title: 'B ghi đè' }], ['POST', `/hello/notes/${idA}/archive`, 'fr04-archive-b-0001', {}]]) {
        const r = await call(m, p, { token: tB, key, body });
        assert.equal(r.status, 404, `${m} ${p} của B: ${r.text}`);
        assert.equal(r.body.error.code, 'NOT_FOUND', r.text);
        assert.doesNotMatch(r.text, /Ghi chú A|nội dung riêng/, 'lỗi không lộ dữ liệu của A');
      }

      // người xem của A (viewer = documents:read): đọc được, không tạo / sửa / lưu trữ được — FORBIDDEN, không lộ gì thêm, không ghi
      const vList = await call('GET', '/hello/notes', { token: tV });
      assert.equal(vList.status, 200, vList.text);
      assert.deepEqual(vList.body.data.data.map((x) => String(x.id)), [idA]);
      const vGet = await call('GET', `/hello/notes/${idA}`, { token: tV });
      assert.equal(vGet.status, 200, vGet.text);
      assert.equal(vGet.body.data.title, 'Ghi chú A (sửa)');
      for (const [m, p, key, body] of [['POST', '/hello/notes', 'fr04-create-v-0001', { title: 'viewer tạo' }], ['PATCH', `/hello/notes/${idA}`, 'fr04-update-v-0001', { title: 'viewer sửa' }], ['POST', `/hello/notes/${idA}/archive`, 'fr04-archive-v-0001', {}]]) {
        const r = await call(m, p, { token: tV, key, body });
        assert.equal(r.status, 403, `${m} ${p} của viewer: ${r.text}`);
        assert.equal(r.body.error.code, 'FORBIDDEN', r.text);
      }

      // dữ liệu che: không vé ⇒ 401; hồ sơ của mỗi chủ chỉ là của chính họ; không lộ băm mật khẩu ở đâu cả
      for (const p of ['/hello/notes', `/hello/notes/${idA}`, '/auth/me']) assert.equal((await call('GET', p)).status, 401, `không vé ${p}`);
      const meA = await call('GET', '/auth/me', { token: tA });
      const meB = await call('GET', '/auth/me', { token: tB });
      assert.equal(meA.status, 200, meA.text); assert.equal(meB.status, 200, meB.text);
      assert.match(meA.text, new RegExp(signA.email.replace('.', '\\.')));
      assert.doesNotMatch(meB.text, new RegExp(signA.email.replace('.', '\\.')), 'B không thấy người dùng của A');
      for (const r of [meA, meB, gA, listA, c1]) assert.doesNotMatch(r.text, /password_hash|passwordHash|\$argon2|\$2[aby]\$/, 'không lộ băm mật khẩu');

      // A lưu trữ được ghi chú của mình
      const arc = await call('POST', `/hello/notes/${idA}/archive`, { token: tA, key: 'fr04-archive-a-0001', body: {} });
      assert.equal(arc.status, 200, arc.text);
    } finally { child.kill(); await done; }

    // CSDL: đúng một ghi chú của A, tiêu đề do A sửa, đã lưu trữ bởi A; B không ghi được gì; không có dòng từ lần sai kiểu
    const rows = (await admin.query("SELECT t.code, n.title, n.body, n.archived_at IS NOT NULL AS archived FROM hello_note n JOIN tenants t ON t.id = n.tenant_id ORDER BY n.id")).rows;
    assert.deepEqual(rows, [{ code: signA.tenant, title: 'Ghi chú A (sửa)', body: 'nội dung riêng của A', archived: true }]);
  } finally { await admin.end(); }
});
