// [2026-12-28 06:38 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB02R4 — hạn dùng khoá API (rubric OB02-R4) trên Postgres thật + Fastify thật, vai oc_app (RLS):
//   tạo có expiresAt (phải ở tương lai) · khoá còn hạn gọi được · quá hạn ⇒ 401 UNAUTHORIZED reason AUTH_API_KEY_EXPIRED · danh sách hiện hạn + expired ·
//   thu hồi vẫn chạy (cả khoá đã quá hạn) · khoá không hạn như cũ · khoá thu hồi / khoá sai ⇒ 401 chung (không lý do).
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { z } from 'zod';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob02_key_expiry');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const { API_KEY_ACTIONS } = await import('../dist/core/api-key-actions.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { defineAction, mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { ERROR_REASONS } = await import('@bizcity/contracts');
const { db } = await import('../dist/db/client.js');

const ping = defineAction({
  id: 'ob02.key.ping', title: 'Ping', permission: 'documents:read', effect: 'read', idempotency: 'natural',
  input: z.object({}), output: z.object({ actor: z.string() }), expose: { http: { method: 'GET', path: '/api/v1/ob02/ping' } },
  async handler(ctx) { return { actor: ctx.actor.id }; },
});
const PW = 'Chu-don-vi-K-2026';
let app, admin, t, tok, k = 0;
const call = (method, path, { body, token, key } = {}) => app.inject({
  method, url: path, ...(body === undefined ? {} : { payload: body }),
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'x-api-key': key } : {}), ...(method === 'GET' ? {} : { 'idempotency-key': `ob02-k-${String(++k).padStart(4, '0')}` }) },
});
const tao = async (body) => { const r = await call('POST', '/api/v1/api-keys', { token: tok, body }); return { status: r.statusCode, body: r.json() }; };

before(async () => {
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...API_KEY_ACTIONS, ping]);
  await app.ready();
  if (!url) return;
  t = await themDonVi(url, 'ob02-k');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  await admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES (1, $1, $2, $2, $3, $4, now())', [t, 'chu@k.vn', await hashPassword(PW), 'owner']);
  const r = await call('POST', '/api/v1/auth/login', { body: { tenantCode: 'ob02-k', email: 'chu@k.vn', password: PW } });
  assert.equal(r.statusCode, 200, r.body);
  tok = r.json().data.accessToken;
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); });

test('AUTH_API_KEY_EXPIRED là lý do ổn định trong hợp đồng lỗi', () => {
  assert.equal(typeof ERROR_REASONS.AUTH_API_KEY_EXPIRED, 'string');
});

test('khoá có hạn: còn hạn gọi được; quá hạn ⇒ 401 AUTH_API_KEY_EXPIRED; danh sách hiện hạn; thu hồi vẫn chạy', { skip }, async () => {
  const han = new Date(Date.now() + 3600_000).toISOString();
  const c = await tao({ name: 'Có hạn', expiresAt: han });
  assert.equal(c.status, 201, JSON.stringify(c.body));
  assert.equal(new Date(c.body.data.expiresAt).getTime(), new Date(han).getTime());
  const ok = await call('GET', '/api/v1/ob02/ping', { key: c.body.data.key });
  assert.equal(ok.statusCode, 200, ok.body); assert.equal(ok.json().data.actor, `apikey:${c.body.data.id}`);

  // không hạn: như trước
  const v = await tao({ name: 'Không hạn' });
  assert.equal(v.body.data.expiresAt, null);
  assert.equal((await call('GET', '/api/v1/ob02/ping', { key: v.body.data.key })).statusCode, 200);

  // hạn trôi qua (đặt lùi ở CSDL)
  await admin.query("UPDATE api_keys SET expires_at = now() - interval '1 minute' WHERE id = $1", [c.body.data.id]);
  const het = await call('GET', '/api/v1/ob02/ping', { key: c.body.data.key });
  assert.equal(het.statusCode, 401);
  assert.equal(het.json().error.code, 'UNAUTHORIZED');
  assert.equal(het.json().error.details.reason, 'AUTH_API_KEY_EXPIRED');

  const ds = (await call('GET', '/api/v1/api-keys', { token: tok })).json().data;
  const a = ds.find((x) => x.id === c.body.data.id), b = ds.find((x) => x.id === v.body.data.id);
  assert.equal(a.expired, true); assert.ok(a.expiresAt);
  assert.equal(b.expired, false); assert.equal(b.expiresAt, null);
  assert.equal(JSON.stringify(ds).includes(c.body.data.key), false, 'danh sách không lộ khoá');

  // thu hồi khoá đã quá hạn vẫn được; sau thu hồi ⇒ 401 chung (không lý do, không lộ khoá có hay không)
  const del = await call('DELETE', `/api/v1/api-keys/${c.body.data.id}`, { token: tok });
  assert.equal(del.statusCode, 200, del.body);
  const sau = await call('GET', '/api/v1/ob02/ping', { key: c.body.data.key });
  assert.equal(sau.statusCode, 401); assert.equal(sau.json().error.details?.reason, undefined);
  // thu hồi khoá không hạn
  assert.equal((await call('DELETE', `/api/v1/api-keys/${v.body.data.id}`, { token: tok })).statusCode, 200);
  assert.equal((await call('GET', '/api/v1/ob02/ping', { key: v.body.data.key })).statusCode, 401);
  const wrong = await call('GET', '/api/v1/ob02/ping', { key: 'kt_khong-co-khoa-nay-123' });
  assert.equal(wrong.statusCode, 401); assert.equal(wrong.json().error.details?.reason, undefined);
});

test('tạo khoá với hạn ở quá khứ / sai khuôn ⇒ VALIDATION_ERROR, không ghi dòng', { skip }, async () => {
  const truoc = (await admin.query('SELECT count(*)::int n FROM api_keys')).rows[0].n;
  for (const expiresAt of [new Date(Date.now() - 1000).toISOString(), '2099-01-01', 'mai']) {
    const r = await tao({ name: 'Sai hạn', expiresAt });
    assert.equal(r.status, 400, `${expiresAt}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.error.code, 'VALIDATION_ERROR');
  }
  assert.equal((await admin.query('SELECT count(*)::int n FROM api_keys')).rows[0].n, truoc);
});
