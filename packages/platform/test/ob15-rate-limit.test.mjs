// [2026-12-28 08:33 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB15-R2 giới hạn tốc độ chung trên Fastify thật + authPlugin thật + Postgres thật (khoá API, vé phiên):
//   quá giới hạn ⇒ 429 RATE_LIMITED + Retry-After + vỏ lỗi chuẩn; cô lập theo đơn vị và theo người gọi; X-Forwarded-For giả bị bỏ qua trừ khi socket là proxy tin cậy;
//   route health / readiness / config.rateLimit=false miễn; khách sai khoá bị hãm theo IP; createServer tắt mặc định, bật bằng cờ.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob15_rl');
const Fastify = (await import('fastify')).default;
const { registerErrorHandler } = await import('../dist/core/http.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { registerApiScopes } = await import('../dist/core/roles.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashApiKey } = await import('../dist/core/security/password.js');
const RL = await import('../dist/core/rate-limit.js');
const { db } = await import('../dist/db/client.js');

registerApiScopes('thu-ob15', { 'thu15:read': ['documents:read'] });

let t1, t2, c;
const K = { a1: 'bk_ob15_a1_' + 'x'.repeat(24), b1: 'bk_ob15_b1_' + 'y'.repeat(24), a2: 'bk_ob15_a2_' + 'z'.repeat(24) };
const apps = [];
let clock = 1_000_000;

async function mkApp(opts = {}) {
  const a = Fastify();
  registerRequestContext(a);
  registerErrorHandler(a);
  if (opts.rate !== null) RL.registerRateLimit(a, { now: () => clock, ...(opts.rate ?? {}) });
  await a.register(authPlugin);
  a.get('/api/v1/thu/doc', async () => ({ ok: true, data: 1 }));
  a.get('/api/v1/thu/pub', { config: { public: true } }, async () => ({ ok: true, data: 'pub' }));
  a.get('/api/v1/thu/free', { config: { rateLimit: false } }, async () => ({ ok: true, data: 'free' }));
  a.get('/api/v1/reports/x', async () => ({ ok: true, data: 'r' }));
  a.get('/api/v1/system/health', { config: { public: true } }, async () => ({ ok: true, data: { status: 'up' } }));
  await a.ready();
  apps.push(a);
  return a;
}
const get = (a, path, { key, ip = '203.0.113.7', xff } = {}) =>
  a.inject({ method: 'GET', url: path, remoteAddress: ip, headers: { ...(key ? { 'x-api-key': key } : {}), ...(xff ? { 'x-forwarded-for': xff } : {}) } });
const burst = async (a, n, path, o) => { const out = []; for (let i = 0; i < n; i++) out.push((await get(a, path, o)).statusCode); return out; };

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'rl-1'); t2 = await themDonVi(url, 'rl-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [t, raw, n] of [[t1, K.a1, 'a1'], [t1, K.b1, 'b1'], [t2, K.a2, 'a2']]) {
    await c.query("INSERT INTO api_keys (tenant_id, name, key_prefix, key_hash, scopes) VALUES ($1, $2, $3, $4, ARRAY['thu15:read'])", [t, n, `bk_ob15_${n}`, hashApiKey(raw)]);
  }
});
after(async () => { for (const a of apps) await a.close(); await c?.end(); await db.destroy(); });

test('OB15 người gọi quá giới hạn ⇒ 429 RATE_LIMITED + Retry-After + vỏ lỗi chuẩn; cửa sổ mới ⇒ lại được', { skip }, async () => {
  const a = await mkApp({ rate: { windowMs: 60_000, limits: { principal: 3, tenant: 100 } } });
  assert.deepEqual(await burst(a, 3, '/api/v1/thu/doc', { key: K.a1 }), [200, 200, 200]);
  const r = await get(a, '/api/v1/thu/doc', { key: K.a1 });
  assert.equal(r.statusCode, 429);
  assert.equal(r.headers['retry-after'], '60');
  const b = r.json();
  assert.equal(b.ok, false);
  assert.equal(b.error.code, 'RATE_LIMITED');
  assert.equal(b.error.details.retryAfter, 60);
  assert.equal(b.error.details.limit, 'principal');
  assert.ok(b.error.requestId);
  // người gọi khác cùng đơn vị không bị ảnh hưởng
  assert.equal((await get(a, '/api/v1/thu/doc', { key: K.b1 })).statusCode, 200);
  clock += 60_000;
  assert.equal((await get(a, '/api/v1/thu/doc', { key: K.a1 })).statusCode, 200, 'cửa sổ mới');
});

test('OB15 giới hạn theo đơn vị: đơn vị 1 hết hạn mức không chặn đơn vị 2', { skip }, async () => {
  const a = await mkApp({ rate: { limits: { principal: 100, tenant: 4 } } });
  assert.deepEqual(await burst(a, 2, '/api/v1/thu/doc', { key: K.a1 }), [200, 200]);
  assert.deepEqual(await burst(a, 2, '/api/v1/thu/doc', { key: K.b1 }), [200, 200]);
  const r = await get(a, '/api/v1/thu/doc', { key: K.b1 });
  assert.equal(r.statusCode, 429);
  assert.equal(r.json().error.details.limit, 'tenant');
  assert.deepEqual(await burst(a, 4, '/api/v1/thu/doc', { key: K.a2 }), [200, 200, 200, 200], 'đơn vị 2 có hạn mức riêng');
});

test('OB15 khách theo IP; X-Forwarded-For giả bị bỏ qua khi không có proxy tin cậy, chỉ được tin khi socket là proxy đã khai', { skip }, async () => {
  const a = await mkApp({ rate: { limits: { anonymousIp: 2 } } });
  // đổi XFF mỗi lần không lách được: vẫn đếm theo IP socket
  assert.deepEqual([
    (await get(a, '/api/v1/thu/pub', { xff: '1.1.1.1' })).statusCode,
    (await get(a, '/api/v1/thu/pub', { xff: '2.2.2.2' })).statusCode,
    (await get(a, '/api/v1/thu/pub', { xff: '3.3.3.3' })).statusCode,
  ], [200, 200, 429]);
  assert.equal((await get(a, '/api/v1/thu/pub', { ip: '198.51.100.9' })).statusCode, 200, 'IP khác có hạn mức riêng');

  const p = await mkApp({ rate: { limits: { anonymousIp: 2 }, trustedProxies: ['10.0.0.0/8'] } });
  const viaProxy = (xff) => get(p, '/api/v1/thu/pub', { ip: '10.1.2.3', xff });
  assert.deepEqual([(await viaProxy('1.1.1.1')).statusCode, (await viaProxy('1.1.1.1')).statusCode, (await viaProxy('1.1.1.1')).statusCode], [200, 200, 429]);
  assert.equal((await viaProxy('2.2.2.2')).statusCode, 200, 'sau proxy tin cậy: khách khác ⇒ hạn mức riêng');
  // khách tự chèn XFF giả trước: proxy nối IP thật vào cuối ⇒ lấy phần tử phải nhất không phải proxy
  assert.equal((await viaProxy('9.9.9.9, 1.1.1.1')).statusCode, 429, 'phần tử trái do khách tự đặt không được tin');
  // không qua proxy tin cậy mà gửi XFF ⇒ bỏ qua
  assert.equal(RL.clientIp('203.0.113.7', '1.1.1.1', ['10.0.0.0/8']), '203.0.113.7');
  assert.equal(RL.clientIp('::ffff:10.0.0.1', '1.1.1.1, 10.0.0.2', ['10.0.0.0/8']), '1.1.1.1');
  assert.equal(RL.clientIp('10.0.0.1', '1.1.1.1', []), '10.0.0.1', 'mặc định không tin XFF');
});

test('OB15 route miễn: health, config.rateLimit=false, nhóm limits:false; nhóm có hạn mức riêng', { skip }, async () => {
  const a = await mkApp({ rate: { limits: { principal: 1, anonymousIp: 1 }, groups: [{ name: 'reports', prefix: '/api/v1/reports/', limits: { principal: 3 } }] } });
  assert.deepEqual(await burst(a, 5, '/api/v1/system/health'), [200, 200, 200, 200, 200]);
  assert.deepEqual(await burst(a, 5, '/api/v1/thu/free', { key: K.a1 }), [200, 200, 200, 200, 200]);
  assert.deepEqual(await burst(a, 2, '/api/v1/thu/doc', { key: K.a1 }), [200, 429]);
  assert.deepEqual(await burst(a, 4, '/api/v1/reports/x', { key: K.a1 }), [200, 200, 200, 429], 'nhóm reports: hạn mức + bộ đếm riêng');
  const off = await mkApp({ rate: { limits: { principal: 1 }, groups: [{ name: 'free', prefix: '/api/v1/reports/', limits: false }] } });
  assert.deepEqual(await burst(off, 3, '/api/v1/reports/x', { key: K.a1 }), [200, 200, 200]);
});

test('OB15 khoá sai lặp lại ⇒ IP bị hãm (429) cả với khoá sai tiếp theo; người dùng hợp lệ cùng IP vẫn qua', { skip }, async () => {
  const a = await mkApp({ rate: { limits: { anonymousIp: 3 } } });
  const bad = 'bk_ob15_bad_' + 'q'.repeat(24);
  assert.deepEqual(await burst(a, 3, '/api/v1/thu/doc', { key: bad }), [401, 401, 401]);
  const r = await get(a, '/api/v1/thu/doc', { key: bad });
  assert.equal(r.statusCode, 429);
  assert.ok(Number(r.headers['retry-after']) > 0);
  assert.equal((await get(a, '/api/v1/thu/doc', { key: K.a1 })).statusCode, 429, 'IP đã hết hạn mức sai khoá: dừng trước khi tra khoá');
  assert.equal((await get(a, '/api/v1/thu/doc', { key: K.a1, ip: '198.51.100.20' })).statusCode, 200);
});

test('OB15 không bật ⇒ không giới hạn (hành vi cũ)', { skip }, async () => {
  const a = await mkApp({ rate: null });
  assert.deepEqual(await burst(a, 30, '/api/v1/thu/pub'), Array(30).fill(200));
});

test('OB15 createServer: tắt mặc định; rateLimit bật ⇒ 429 trên route API, health vẫn trả lời', { skip }, async () => {
  process.env.LOG_LEVEL = 'error';
  const S = await import('../../server/dist/index.js');
  const off = await S.createServer({ profile: 'dev', logger: false });
  try { assert.deepEqual(await burst(off.app, 5, '/api/v1/meta/about'), Array(5).fill(200)); } finally { await off.app.close(); }
  const on = await S.createServer({ profile: 'dev', logger: false, rateLimit: { limits: { anonymousIp: 2 } } });
  try {
    assert.deepEqual(await burst(on.app, 3, '/api/v1/meta/about'), [200, 200, 429]);
    const h = await burst(on.app, 5, '/api/v1/system/health');
    assert.ok(h.every((s) => s !== 429), `health không bị giới hạn: ${h}`);
  } finally { await on.close(); }
});
