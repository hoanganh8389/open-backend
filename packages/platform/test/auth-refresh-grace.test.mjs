// [2026-12-28 10:21 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027, L-266) — làm mới vé khi có nhiều cửa sổ: hai tab cùng lúc, mất trả lời rồi gửi lại, vé truy cập của cửa sổ khác,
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
const claims = (jwt) => JSON.parse(Buffer.from(jwt.split('.')[1], 'base64url').toString('utf8'));
const ssnOf = (jwt) => claims(jwt).ssn;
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

test('hàm quyết định: trong khoảng cho phép chỉ cấp vé truy cập, và chỉ khi họ phiên còn sống và người dùng còn hợp lệ; đúng biên 30 giây', () => {
  const now = 1796400000;
  const row = { revokedReason: 'rotated', expiresAt: now + 3600, familyStart: now - 3600, userActive: true, sessionVersionOk: true, familyLive: true };
  const d = (x) => { const r = P.refreshDecision({ ...row, ...x }, now); return r.outcome; };
  assert.equal(P.AUTH_POLICY.refreshGraceSeconds, 30);
  assert.equal(d({ rotatedAgoSec: 0 }), 'access_only');
  assert.equal(d({ rotatedAgoSec: 30 }), 'access_only');
  assert.equal(d({ rotatedAgoSec: 31 }), 'revoke_family');
  assert.equal(d({}), 'revoke_family', 'không biết lúc xoay ⇒ coi như quá hạn');
  assert.equal(d({ rotatedAgoSec: 5, familyLive: false }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, userActive: false }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, sessionVersionOk: false }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, expiresAt: now }), 'reject');
  assert.equal(d({ rotatedAgoSec: 5, revokedReason: 'logout' }), 'reject');
});

/** Trả lời trong khoảng cho phép: đúng một vé truy cập ≤ 30 phút, không vé làm mới, không đụng cookie. */
function chiVeTruyCap(res) {
  assert.equal(res.statusCode, 200, res.body);
  const d = res.json().data;
  assert.deepEqual(Object.keys(d).sort(), ['accessToken', 'expiresAt', 'mustChangePassword', 'user']);
  assert.equal(res.headers['set-cookie'], undefined, 'không đặt cũng không xoá cookie');
  const c = claims(d.accessToken), con = c.exp - Date.now() / 1000;
  assert.ok(con > 0 && con <= 1801, `hạn ${con} giây`);
  assert.equal(Date.parse(d.expiresAt) / 1000, c.exp);
  return d.accessToken;
}
const dong = async (fam) => (await q('SELECT count(*)::int AS n FROM user_sessions WHERE family_id = $1', [fam])).rows[0].n;
const bangChung = async (fam) => (await q("SELECT result_ok, after_data->>'reason' AS ly_do FROM audit_logs WHERE action = 'core.auth.refresh' AND object_id = $1 ORDER BY id", [fam])).rows;

test('hai cửa sổ chung cookie làm mới cùng lúc: cả hai chạy tiếp, và các lần làm mới sau của cả hai vẫn được', { skip }, async () => {
  const s = await phien();
  let hop = s.rt; // cookie chung của trình duyệt
  for (let vong = 1; vong <= 3; vong += 1) {
    const kq = await Promise.all([refresh(hop), refresh(hop)]);
    const xoay = kq.filter((r) => rtOf(r)), kem = kq.filter((r) => !rtOf(r));
    assert.deepEqual([xoay.length, kem.length], [1, 1], `vòng ${vong}: đúng một cửa sổ được vé làm mới`);
    const a = tk(xoay[0]).at, b = chiVeTruyCap(kem[0]);
    assert.deepEqual([await use(a), await use(b)], [200, 200]);
    hop = rtOf(xoay[0]);
    assert.equal(await song(s.fam), 1);
    assert.equal(await dong(s.fam), vong + 1, 'không có phiên sinh thêm');
    await lui(s.fam, 1700); // tới gần lúc vé truy cập hết hạn
  }
  // Lần làm mới sau, lần lượt từng cửa sổ, vẫn bằng cookie chung.
  for (let lan = 0; lan < 2; lan += 1) { const r = tk(await refresh(hop)); assert.equal(await use(r.at), 200); hop = r.rt; await lui(s.fam, 1700); }
  const at = tk(await refresh(hop)).at;
  assert.equal((await call('GET', '/api/v1/auth/me', { token: at })).json().data.sessions, 1);
});

test('vé cũ bị người khác cầm: trong 30 giây chỉ đổi được vé truy cập ngắn, không cách nào kéo dài', { skip }, async () => {
  const s = await phien();
  const chu = tk(await refresh(s.rt));
  for (const refreshTransport of ['body', 'cookie', undefined]) {
    const at = chiVeTruyCap(await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: s.rt, refreshTransport } }));
    assert.equal(await use(at), 200);
    assert.equal(ssnOf(at), ssnOf(chu.at), 'gắn với phiên nối tiếp đang sống');
    // cầm vé truy cập đó thì không đổi được vé nào khác
    assert.equal((await call('POST', '/api/v1/auth/refresh', { token: at, body: {} })).statusCode, 401);
  }
  assert.equal(await dong(s.fam), 2, 'không phiên mới');
  const tiep = tk(await refresh(chu.rt)); // chủ vẫn làm mới bình thường
  await lui(s.fam, 31);
  const lai = await call('POST', '/api/v1/auth/refresh', { body: { refreshToken: s.rt, refreshTransport: 'body' } });
  assert.equal(reasonOf(lai), '401 AUTH_REFRESH_REUSED');
  assert.equal(await use(tiep.at), 401, 'phát hiện dùng lại ⇒ thu hồi cả họ');
});

test('vé truy cập trong khoảng cho phép không dài hơn phiên nối tiếp; không còn phiên sống ⇒ từ chối', { skip }, async () => {
  const s = await phien();
  const b = tk(await refresh(s.rt));
  await q("UPDATE user_sessions SET expires_at = now() + interval '60 seconds' WHERE id = $1", [ssnOf(b.at)]);
  const at = chiVeTruyCap(await refresh(s.rt));
  assert.ok(claims(at).exp - Date.now() / 1000 <= 61);
  await q("UPDATE user_sessions SET expires_at = now() - interval '1 second' WHERE id = $1", [ssnOf(b.at)]);
  assert.equal(reasonOf(await refresh(s.rt)), '401 AUTH_SESSION_REVOKED');
});

test('trả lời bị mất: gửi lại trong 30 giây dùng tiếp được tới hết vé truy cập, không bị ghi là dùng lại; sau đó đăng nhập lại', { skip }, async () => {
  const s = await phien();
  tk(await refresh(s.rt)); // máy khách không nhận được trả lời này
  const at = chiVeTruyCap(await refresh(s.rt));
  assert.equal(await use(at), 200);
  assert.deepEqual(await bangChung(s.fam), [{ result_ok: true, ly_do: 'rotated_grace' }]);
  assert.equal(await song(s.fam), 1, 'không thu hồi gì');
  await lui(s.fam, 1800); // vé truy cập hết hạn; trình duyệt chỉ còn cookie cũ
  assert.equal((await refresh(s.rt)).statusCode, 401);
  assert.equal(await use((await s.login()).at), 200, 'đăng nhập lại được');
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
  const b = tk(await refresh(s.rt)), c = { at: chiVeTruyCap(await refresh(s.rt)) };
  await lui(s.fam, 31);
  assert.equal(reasonOf(await refresh(s.rt)), '401 AUTH_REFRESH_REUSED');
  assert.equal(await song(s.fam), 0);
  assert.deepEqual([await use(s.at), await use(b.at), await use(c.at)], [401, 401, 401]);
  assert.equal(reasonOf(await refresh(b.rt)), '401 AUTH_SESSION_REVOKED');
});

test('đăng xuất ở một cửa sổ (kể cả bằng vé đã xoay, vé ngắn): vé trong khoảng cho phép và cửa sổ kia hết ngay, máy khác không ảnh hưởng', { skip }, async () => {
  for (const cu of ['xoay', 'moi', 'ngan']) {
    const s = await phien(), khac = await s.login();
    const b = tk(await refresh(s.rt)), c = { at: chiVeTruyCap(await refresh(s.rt)) };
    const out = await call('POST', '/api/v1/auth/logout', { token: { xoay: s.at, moi: b.at, ngan: c.at }[cu], body: {} });
    assert.equal(out.statusCode, 200, out.body);
    assert.equal(await song(s.fam), 0);
    for (const rt of [s.rt, b.rt]) assert.equal(reasonOf(await refresh(rt)), '401 AUTH_SESSION_REVOKED');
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
    const b = tk(await refresh(s.rt)), ngan = chiVeTruyCap(await refresh(s.rt));
    const r = await lam(s, b.at);
    assert.equal(r.statusCode, 200, `${ten}: ${r.body}`);
    assert.equal(reasonOf(await refresh(s.rt)), '401 AUTH_SESSION_REVOKED', ten);
    assert.deepEqual([await use(s.at), await use(b.at), await use(ngan)], [401, 401, 401], ten);
  }
});
