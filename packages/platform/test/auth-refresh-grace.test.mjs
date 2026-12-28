// [2026-12-28 10:21 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027, L-263) — làm mới vé khi có nhiều cửa sổ: hai tab cùng lúc, mất trả lời rồi gửi lại, vé truy cập của cửa sổ khác,
//   dùng lại sau khoảng cho phép ⇒ thu hồi cả họ; đăng xuất / đổi mật khẩu / khoá tài khoản cắt ngay cả vé còn trong khoảng cho phép. Postgres thật + Fastify thật, vai oc_app.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_auth_grace');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const A = await import('../dist/core/auth-actions.js');
const { authPlugin, requireUser } = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const P = await import('../dist/core/security/auth-policy.js');
const { db } = await import('../dist/db/client.js');

const PW = 'Mat-khau-dung-1', PW_MOI = 'Ngua-xanh-moi-77';
let app, admin, tenant, seq = 0;
const q = (s, v) => admin.query(s, v);
const call = (method, path, { body, token, cookie } = {}) => app.inject({
  method, url: path, remoteAddress: `198.51.100.${(seq += 1) % 250}`, ...(body === undefined ? {} : { payload: body }),
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(cookie ? { cookie: `${A.REFRESH_COOKIE}=${cookie}` } : {}) },
});
const rtOf = (res) => /bizcity_rt=([^;]*)/.exec([].concat(res.headers['set-cookie'] ?? []).join('\n'))?.[1];
const reasonOf = (res) => `${res.statusCode} ${res.json().error?.details?.reason ?? ''}`.trim();
const ssnOf = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8')).ssn;
const refresh = (cookie) => call('POST', '/api/v1/auth/refresh', { cookie });
const use = async (token) => (await call('GET', '/api/v1/thu', { token })).statusCode;
const tk = (res) => { assert.equal(res.statusCode, 200, res.body); return { at: res.json().data.accessToken, rt: rtOf(res) }; };
/** Người mới + một phiên: mỗi ca một người, không ảnh hưởng nhau. */
let uid = 100;
async function phien() {
  const id = (uid += 1), email = `u${id}@a.vn`;
  await q("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, 'Người thử', $4, 'owner', now())", [id, tenant, email, await hashPassword(PW)]);
  const login = async () => tk(await call('POST', '/api/v1/auth/login', { body: { email, password: PW } }));
  const s = await login();
  return { id, ...s, login, fam: (await q('SELECT family_id FROM user_sessions WHERE id = $1', [ssnOf(s.at)])).rows[0].family_id };
}
const song = async (fam) => (await q('SELECT count(*)::int AS n FROM user_sessions WHERE family_id = $1 AND revoked_at IS NULL', [fam])).rows[0].n;
/** Lùi lúc xoay về quá khứ thay vì chờ đồng hồ. */
const lui = (fam, sec) => q("UPDATE user_sessions SET revoked_at = revoked_at - make_interval(secs => $2) WHERE family_id = $1 AND revoked_reason = 'rotated'", [fam, sec]);

before(async () => {
  if (!url) return;
  tenant = await themDonVi(url, 'dv-a');
  admin = new pg.Client({ connectionString: url });
  await admin.connect();
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app);
  registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...A.AUTH_ACTIONS]);
  app.get('/api/v1/thu', { preHandler: requireUser() }, async (req) => ({ actor: req.auth.actor }));
  await app.ready();
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

test('hàm quyết định: trong khoảng cho phép chỉ cấp vé khi họ phiên còn sống và người dùng còn hợp lệ; đúng biên 30 giây', () => {
  const now = 1796400000;
  const row = { revokedReason: 'rotated', expiresAt: now + 3600, familyStart: now - 3600, userActive: true, sessionVersionOk: true, familyLive: true };
  const d = (x) => { const r = P.refreshDecision({ ...row, ...x }, now); return r.outcome + (r.grace ? '+grace' : ''); };
  assert.equal(P.REFRESH_GRACE_SECONDS, 30);
  assert.equal(d({ rotatedAgoSec: 0 }), 'rotate+grace');
  assert.equal(d({ rotatedAgoSec: 30 }), 'rotate+grace');
  assert.equal(d({ rotatedAgoSec: 31 }), 'revoke_family');
  assert.equal(d({}), 'revoke_family', 'không biết lúc xoay ⇒ như chuẩn 1.2.1');
  assert.equal(d({ rotatedAgoSec: 5, familyLive: false }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, userActive: false }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, sessionVersionOk: false }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, expiresAt: now }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, revokedReason: 'logout' }), 'reject');
});

test('hai tab làm mới cùng lúc bằng một vé: cả hai vào được, không ai bị văng, làm mới tiếp được', { skip }, async () => {
  const s = await phien();
  const [a, b] = (await Promise.all([refresh(s.rt), refresh(s.rt)])).map(tk);
  assert.notEqual(a.rt, b.rt);
  assert.deepEqual([await use(a.at), await use(b.at)], [200, 200]);
  const a2 = tk(await refresh(a.rt)), b2 = tk(await refresh(b.rt));
  assert.deepEqual([await use(a2.at), await use(b2.at)], [200, 200]);
  assert.equal((await call('GET', '/api/v1/auth/me', { token: a2.at })).json().data.sessions, 1, 'nhiều cửa sổ của một lần đăng nhập đếm là một phiên');
});

test('trả lời bị mất: gửi lại vé vừa thay thì nhận vé mới; lần dùng lại đó có bằng chứng', { skip }, async () => {
  const s = await phien();
  tk(await refresh(s.rt)); // máy khách không nhận được trả lời này
  const again = tk(await refresh(s.rt));
  assert.equal(await use(again.at), 200);
  const ev = (await q("SELECT result_ok, after_data FROM audit_logs WHERE action = 'core.auth.refresh' AND object_id = $1", [s.fam])).rows;
  assert.equal(ev.length, 1);
  assert.equal(ev[0].result_ok, true);
  assert.match(JSON.stringify(ev[0].after_data), /rotated_grace/);
});

test('làm mới ở một cửa sổ không làm hỏng vé truy cập cửa sổ khác đang dùng', { skip }, async () => {
  const s = await phien();
  const b = tk(await refresh(s.rt));
  await lui(s.fam, 600);
  assert.equal(await use(s.at), 200, 'vé truy cập cũ dùng tới hết hạn của chính nó');
  assert.equal(await use(b.at), 200);
  const up = await call('POST', '/api/v1/auth/step-up', { token: s.at, body: { password: PW } });
  assert.equal(up.statusCode, 200, up.body);
});

test('dùng lại vé cũ sau khoảng cho phép: thu hồi cả họ, mọi vé của họ hết hiệu lực', { skip }, async () => {
  const s = await phien();
  const b = tk(await refresh(s.rt)), c = tk(await refresh(s.rt));
  await lui(s.fam, 31);
  assert.equal(reasonOf(await refresh(s.rt)), '401 AUTH_REFRESH_REUSED');
  assert.equal(await song(s.fam), 0);
  assert.deepEqual([await use(s.at), await use(b.at), await use(c.at)], [401, 401, 401]);
  assert.equal(reasonOf(await refresh(b.rt)), '401 AUTH_SESSION_REVOKED');
});

test('đăng xuất ở một cửa sổ (kể cả bằng vé đã xoay): vé trong khoảng cho phép và cửa sổ kia hết ngay, máy khác không ảnh hưởng', { skip }, async () => {
  for (const cu of [false, true]) {
    const s = await phien(), khac = await s.login();
    const b = tk(await refresh(s.rt)), c = tk(await refresh(s.rt));
    const out = await call('POST', '/api/v1/auth/logout', { token: cu ? s.at : b.at, body: {} });
    assert.equal(out.statusCode, 200, out.body);
    assert.equal(await song(s.fam), 0);
    for (const rt of [s.rt, b.rt, c.rt]) assert.equal(reasonOf(await refresh(rt)), '401 AUTH_SESSION_REVOKED');
    assert.deepEqual([await use(s.at), await use(b.at), await use(c.at)], [401, 401, 401]);
    assert.equal(await use(khac.at), 200);
  }
});

test('làm mới chạy cùng lúc với đăng xuất: xong cả hai thì không còn phiên nào sống', { skip }, async () => {
  for (let i = 0; i < 8; i += 1) {
    const s = await phien();
    const b = tk(await refresh(s.rt));
    await Promise.all([refresh(s.rt), call('POST', '/api/v1/auth/logout', { token: b.at, body: {} }), refresh(b.rt)]);
    assert.equal(await song(s.fam), 0, `lượt ${i}`);
  }
});

test('đổi mật khẩu, đăng xuất mọi máy, khoá tài khoản: vé trong khoảng cho phép hết hiệu lực ngay', { skip }, async () => {
  const cat = {
    'đổi mật khẩu': (s, at) => call('POST', '/api/v1/auth/change-password', { token: at, body: { currentPassword: PW, newPassword: PW_MOI } }),
    'đăng xuất mọi máy': (s, at) => call('POST', '/api/v1/auth/logout', { token: at, body: { all: true } }),
    'khoá tài khoản': async (s) => { await q('UPDATE users SET is_active = false WHERE id = $1', [s.id]); return { statusCode: 200 }; },
  };
  for (const [ten, lam] of Object.entries(cat)) {
    const s = await phien();
    const b = tk(await refresh(s.rt));
    const r = await lam(s, b.at);
    assert.equal(r.statusCode, 200, `${ten}: ${r.body}`);
    assert.equal(reasonOf(await refresh(s.rt)), '401 AUTH_SESSION_REVOKED', ten);
    assert.deepEqual([await use(s.at), await use(b.at)], [401, 401], ten);
  }
});
