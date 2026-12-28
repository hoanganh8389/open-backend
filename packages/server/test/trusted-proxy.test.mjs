// [2026-12-28 10:21 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027, L-267) — địa chỉ khách sau máy chủ web: mặc định không tin X-Forwarded-For; chỉ tin khi kết nối đến từ địa chỉ đã khai.
//   Bộ hãm đăng nhập (login.ip) đếm theo địa chỉ đó ⇒ chưa khai thì mọi cửa hàng sau cùng một máy chủ web chung một mức hãm; khai rồi thì mỗi khách một mức.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

const url = await csdlMoi('oc_t_trusted_proxy');
process.env.LOG_LEVEL = 'error';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const S = await import('../dist/index.js');
const pg = createRequire(new URL('../../platform/package.json', import.meta.url))('pg');

const handles = [];
let admin;
before(async () => { if (url) { admin = new pg.Client({ connectionString: url }); await admin.connect(); } });
after(async () => { await admin?.end(); for (const h of handles) await h.close().catch(() => {}); });
const PROXY = '10.0.0.5';
const extend = (app) => { app.get('/api/v1/ai', { config: { public: true } }, async (req) => ({ ip: req.ip, host: req.host })); };
async function may(opts = {}) {
  const s = await S.createServer({ profile: 'dev', logger: false, observability: false, auth: true, extend, ...opts });
  handles.push(s);
  return s.app;
}
const ipCua = async (app, from, xff, extra = {}) => (await app.inject({ url: '/api/v1/ai', remoteAddress: from, headers: { ...(xff ? { 'x-forwarded-for': xff } : {}), ...extra } })).json();
const dangNhapSai = async (app, from, xff, email) => (await app.inject({ method: 'POST', url: '/api/v1/auth/login', remoteAddress: from, headers: { 'x-forwarded-for': xff }, payload: { email, password: 'sai-mat-khau-1' } })).json().error?.details?.reason;

test('mặc định: X-Forwarded-For bị bỏ qua', { skip }, async () => {
  assert.equal((await ipCua(await may(), PROXY, '203.0.113.7')).ip, PROXY);
});

test('đã khai: lấy địa chỉ khách do máy chủ web ghi; phần khách tự thêm và kết nối ngoài danh sách bị bỏ qua', { skip }, async () => {
  const app = await may({ trustedProxies: [PROXY, '172.18.0.0/16', 'FD00:1:0::9'] });
  assert.equal((await ipCua(app, PROXY, '203.0.113.7')).ip, '203.0.113.7');
  assert.equal((await ipCua(app, PROXY, '1.2.3.4, 203.0.113.7')).ip, '203.0.113.7', 'phần bên trái do khách tự gửi');
  assert.equal((await ipCua(app, PROXY, '203.0.113.7, 172.18.0.9')).ip, '203.0.113.7', 'hai lớp máy chủ web đều khai');
  assert.equal((await ipCua(app, '::ffff:10.0.0.5', '203.0.113.7')).ip, '203.0.113.7', 'IPv4 trong socket IPv6');
  assert.equal((await ipCua(app, 'fd00:1::9', '2001:db8::1')).ip, '2001:db8::1');
  assert.equal((await ipCua(app, '198.51.100.9', '203.0.113.7')).ip, '198.51.100.9', 'kết nối thẳng, không qua máy chủ đã khai');
  assert.equal((await ipCua(app, PROXY)).ip, PROXY);
  assert.equal((await ipCua(app, PROXY, 'unknown')).ip, PROXY, 'giá trị không phải địa chỉ ⇒ giữ địa chỉ kết nối, vẫn bị đếm');
  assert.equal((await ipCua(app, PROXY, '203.0.113.7, rac')).ip, PROXY);
  assert.equal((await ipCua(app, PROXY, '203.0.113.7', { host: 'a.vn', 'x-forwarded-host': 'b.vn' })).host, 'a.vn', 'chỉ đổi địa chỉ, không tin tên miền');
});

test('khai qua biến môi trường; tuỳ chọn trong mã thắng', { skip }, async () => {
  process.env.BIZCITY_TRUSTED_PROXIES = ` ${PROXY} , 172.18.0.0/16`;
  try {
    assert.equal((await ipCua(await may(), PROXY, '203.0.113.7')).ip, '203.0.113.7');
    assert.equal((await ipCua(await may({ trustedProxies: [] }), PROXY, '203.0.113.7')).ip, PROXY);
    process.env.BIZCITY_TRUSTED_PROXIES = '*';
    await assert.rejects(may(), /BIZCITY_TRUSTED_PROXIES|trustedProxies/);
  } finally { delete process.env.BIZCITY_TRUSTED_PROXIES; }
});

test('một danh sách cho cả giới hạn tốc độ và req.ip; khai ở rateLimit cũng bị kiểm như nhau', { skip }, async () => {
  const lim = { limits: { anonymousIp: 2 } };
  const goi = async (app, xff) => (await app.inject({ url: '/api/v1/ai', remoteAddress: PROXY, headers: { 'x-forwarded-for': xff } })).statusCode;
  for (const opts of [{ trustedProxies: [PROXY], rateLimit: lim }, { rateLimit: { ...lim, trustedProxies: [PROXY] } }]) {
    const app = await may(opts);
    assert.equal((await ipCua(app, PROXY, '203.0.113.7')).ip, '203.0.113.7');
    assert.deepEqual([await goi(app, '203.0.113.7'), await goi(app, '203.0.113.7'), await goi(app, '203.0.113.8')], [200, 429, 200]);
  }
  await assert.rejects(may({ rateLimit: { ...lim, trustedProxies: ['0.0.0.0/0'] } }), /trustedProxies/);
});

test('từ chối khai kiểu "tin tất cả": sai là không khởi động', { skip }, async () => {
  for (const x of ['*', 'true', 'all', 'loopback', 'proxy.local', '', '0.0.0.0/0', '0.0.0.0/1', '::/0', '::ffff:0:0/96', '::ffff:10.0.0.5', '2000::/3', 'fd00:1::/64', '10.0.0.0/33', '10.0.0.0/8.0', '10.0.0/8', '10.0.0.0/', 1, true, null]) {
    await assert.rejects(may({ trustedProxies: [x] }), (e) => e.code === 'UAR_CONFIG_MISSING' && /trustedProxies/.test(e.message), String(x));
  }
  await assert.rejects(may({ trustedProxies: true }), /trustedProxies/);
  await assert.rejects(may({ trustedProxies: PROXY }), /trustedProxies/);
});

test('mức hãm đăng nhập: chưa khai thì các cửa hàng sau cùng máy chủ web chung một mức; khai rồi thì mỗi khách một mức', { skip }, async () => {
  for (const [khai, mong] of [[undefined, 'AUTH_THROTTLED'], [[PROXY], 'AUTH_INVALID_CREDENTIALS']]) {
    await admin.query('DELETE FROM auth_throttle');
    const app = await may({ trustedProxies: khai });
    for (let i = 0; i < 50; i += 1) await dangNhapSai(app, PROXY, '203.0.113.7', `a${i}@a.vn`);
    assert.equal(await dangNhapSai(app, PROXY, '203.0.113.7', 'cuoi@a.vn'), 'AUTH_THROTTLED', 'cửa hàng gõ sai quá mức thì bị hãm');
    assert.equal(await dangNhapSai(app, PROXY, '203.0.113.8', 'khac@a.vn'), mong, khai ? 'cửa hàng khác không bị vạ lây' : 'cửa hàng khác bị hãm chung');
  }
});
