// [2026-12-28 07:12 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB13R3 — action quản trị webhook thông báo trên Postgres thật + Fastify thật, vai oc_app (RLS):
//   chưa đăng nhập / người thiếu settings:write / khoá API ⇒ bị từ chối · đổi phải xác thực lại · bí mật chỉ trả khi tạo / xoay (gửi lại cùng khoá ⇒ đã che) ·
//   xem chỉ thấy URL đã che + gợi ý 4 ký tự · xoay ⇒ chữ ký bằng bí mật cũ không còn đúng · nhật ký / bằng chứng / phản hồi lưu không có bí mật · gỡ ⇒ hết cấu hình.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { sql } from 'kysely';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
const url = await csdlMoi('oc_t_ob13_r3_webhook');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const { API_KEY_ACTIONS } = await import('../dist/core/api-key-actions.js');
const { NOTIFY_WEBHOOK_ACTIONS, maskWebhookUrl } = await import('../dist/core/notify-webhook-actions.js');
const { NOTIFY_WEBHOOK_SECRETS, verifyNotifySignature } = await import('../dist/core/notify-senders.js');
const { signHmac } = await import('../dist/core/sync-wire.js');
const { secretsFor, useSecretsMasterKey } = await import('../dist/core/secrets.js');
const { registerRoles } = await import('../dist/core/roles.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const { db } = await import('../dist/db/client.js');

const PW = 'Chu-don-vi-W-2026', PW2 = 'Nhan-vien-W-2026';
let app, admin, t, tok, tokNv, apiKey, k = 0;
const call = (method, path, { body, token, key, idem } = {}) => app.inject({
  method, url: path, ...(body === undefined ? {} : { payload: body }),
  headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'x-api-key': key } : {}), ...(method === 'GET' ? {} : { 'idempotency-key': idem ?? `ob13w-${String(++k).padStart(4, '0')}` }) },
});
const login = async (email, password) => {
  const r = await call('POST', '/api/v1/auth/login', { body: { tenantCode: 'ob13-w', email, password } });
  assert.equal(r.statusCode, 200, r.body); return r.json().data.accessToken;
};
const stored = () => db.transaction().execute(async (trx) => {
  await sql`SELECT set_config('bizcity.tenant_id', ${String(t)}, true)`.execute(trx);
  const s = secretsFor(trx, { tenantId: String(t), module: 'notify', actor: 'system:test', readOnly: true });
  return { url: await s.get(NOTIFY_WEBHOOK_SECRETS.url), secret: await s.get(NOTIFY_WEBHOOK_SECRETS.secret) };
});
const HOOK = 'https://hooks.lean.vn/bizcity/notify?token=bi-mat-trong-query';
const seen = []; // mọi bí mật đã trả về — không được nằm trong nhật ký / bằng chứng / phản hồi lưu

before(async () => {
  useSecretsMasterKey(Buffer.alloc(32, 9).toString('hex'));
  registerRoles('ob13r3', [{ key: 'nv_ob13r3', label: 'Nhân viên', permissions: ['documents:read'] }]);
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...API_KEY_ACTIONS, ...NOTIFY_WEBHOOK_ACTIONS]);
  await app.ready();
  if (!url) return;
  t = await themDonVi(url, 'ob13-w');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  await admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES (1, $1, $2, $2, $3, $4, now())', [t, 'chu@w.vn', await hashPassword(PW), 'owner']);
  await admin.query('INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES (2, $1, $2, $2, $3, $4, now())', [t, 'nv@w.vn', await hashPassword(PW2), 'nv_ob13r3']);
  tok = await login('chu@w.vn', PW);
  tokNv = await login('nv@w.vn', PW2);
  const kr = await call('POST', '/api/v1/api-keys', { token: tok, body: { name: 'Máy chủ', scopes: ['documents:write'] } });
  assert.equal(kr.statusCode, 201, kr.body); apiKey = kr.json().data.key;
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); useSecretsMasterKey(undefined); });

test('che URL: bỏ query và thông tin đăng nhập, giữ host + đường dẫn', () => {
  assert.equal(maskWebhookUrl('https://u:p@h.vn:8443/a/b?x=1'), 'https://***@h.vn:8443/a/b?***');
  assert.equal(maskWebhookUrl('https://h.vn/a'), 'https://h.vn/a');
  assert.equal(maskWebhookUrl('khong-phai-url'), '***');
});

test('từ chối: chưa đăng nhập, thiếu settings:write, khoá API; URL sai ⇒ VALIDATION', { skip }, async () => {
  assert.equal((await call('GET', '/api/v1/notify/webhook')).statusCode, 401);
  for (const [m, p, body] of [['GET', '/api/v1/notify/webhook'], ['PUT', '/api/v1/notify/webhook', { url: HOOK, confirmPassword: PW2 }], ['POST', '/api/v1/notify/webhook/rotate', { confirmPassword: PW2 }], ['POST', '/api/v1/notify/webhook/clear', { confirmPassword: PW2 }]]) {
    const nv = await call(m, p, { token: tokNv, body });
    assert.equal(nv.statusCode, 403, `${m} ${p} nhân viên: ${nv.body}`);
    assert.equal(nv.json().error.details.permission, 'settings:write');
    const kh = await call(m, p, { key: apiKey, body: body && { url: body.url } });
    assert.equal(kh.statusCode, 403, `${m} ${p} khoá API: ${kh.body}`);
  }
  const sai = await call('PUT', '/api/v1/notify/webhook', { token: tok, body: { url: 'http://hooks.lean.vn/x', confirmPassword: PW } });
  assert.equal(sai.statusCode, 400, sai.body);
  assert.equal((await stored()).url, null, 'không ghi gì');
});

test('đặt: phải xác thực lại; bí mật trả một lần; đổi URL không trả bí mật; gửi lại cùng khoá ⇒ đã che; xem chỉ thấy bản che', { skip }, async () => {
  const chua = await call('PUT', '/api/v1/notify/webhook', { token: tok, body: { url: HOOK } });
  assert.equal(chua.statusCode, 403); assert.equal(chua.json().error.details.reason, 'AUTH_STEP_UP_REQUIRED');
  const sai = await call('PUT', '/api/v1/notify/webhook', { token: tok, body: { url: HOOK, confirmPassword: 'sai-mat-khau' } });
  assert.equal(sai.statusCode, 403);
  assert.equal((await stored()).url, null);

  const r = await call('PUT', '/api/v1/notify/webhook', { token: tok, idem: 'ob13w-dat-lan-dau', body: { url: HOOK, confirmPassword: PW } });
  assert.equal(r.statusCode, 200, r.body);
  const d = r.json().data;
  assert.equal(d.created, true); assert.match(d.secret, /^whsec_[A-Za-z0-9_-]{43}$/);
  assert.equal(d.url, 'https://hooks.lean.vn/bizcity/notify?***');
  assert.equal(d.secretHint, `whsec_…${d.secret.slice(-4)}`);
  seen.push(d.secret);
  assert.deepEqual(await stored(), { url: HOOK, secret: d.secret });

  // gửi lại đúng khoá ⇒ bản phản hồi đã lưu, bí mật đã che
  const lai = await call('PUT', '/api/v1/notify/webhook', { token: tok, idem: 'ob13w-dat-lan-dau', body: { url: HOOK, confirmPassword: PW } });
  assert.equal(lai.statusCode, 200, lai.body);
  assert.notEqual(lai.json().data.secret, d.secret, 'bí mật không trả lại sau lần tạo');

  // đổi URL (phiên đã xác thực lại trong 10 phút ⇒ không cần mật khẩu) ⇒ giữ bí mật, không trả
  const doi = await call('PUT', '/api/v1/notify/webhook', { token: tok, body: { url: 'https://hooks.lean.vn/v2' } });
  assert.equal(doi.statusCode, 200, doi.body);
  assert.equal(doi.json().data.created, false); assert.equal('secret' in doi.json().data, false);
  assert.deepEqual(await stored(), { url: 'https://hooks.lean.vn/v2', secret: d.secret });

  const xem = await call('GET', '/api/v1/notify/webhook', { token: tok });
  assert.equal(xem.statusCode, 200, xem.body);
  assert.deepEqual(xem.json().data, { configured: true, url: 'https://hooks.lean.vn/v2', secretHint: d.secretHint });
  assert.equal(xem.body.includes(d.secret), false);
});

test('xoay: bí mật mới trả một lần; chữ ký bằng bí mật cũ không còn đúng', { skip }, async () => {
  const cu = (await stored()).secret;
  const body = JSON.stringify({ type: 'bizcity.notification', id: 'x' });
  const kyCu = signHmac(cu, body);
  assert.equal(verifyNotifySignature(cu, body, kyCu), true);
  const r = await call('POST', '/api/v1/notify/webhook/rotate', { token: tok, body: { confirmPassword: PW } });
  assert.equal(r.statusCode, 200, r.body);
  const moi = r.json().data.secret;
  seen.push(moi);
  assert.notEqual(moi, cu);
  const s = await stored();
  assert.equal(s.secret, moi); assert.equal(s.url, 'https://hooks.lean.vn/v2', 'URL giữ nguyên');
  assert.equal(verifyNotifySignature(s.secret, body, kyCu), false, 'chữ ký cũ hết đúng');
  assert.equal(verifyNotifySignature(s.secret, body, signHmac(moi, body)), true);
  const xem = (await call('GET', '/api/v1/notify/webhook', { token: tok })).json().data;
  assert.equal(xem.secretHint, `whsec_…${moi.slice(-4)}`);
});

test('nhật ký + bằng chứng + phản hồi lưu: có việc đặt / xoay, không có bí mật', { skip }, async () => {
  // ghi trong action ⇒ gộp vào bản bằng chứng của action (notes.audit), cùng giao dịch
  const a = (await admin.query("SELECT action, after_data FROM audit_logs WHERE tenant_id = $1 AND action LIKE 'core.notify-webhook.%' AND result_ok ORDER BY id", [t])).rows;
  const notes = a.flatMap((r) => (r.after_data.notes?.audit ?? []).filter((n) => n.action.startsWith('notify_webhook.')));
  assert.deepEqual(notes.map((n) => n.action), ['notify_webhook.set', 'notify_webhook.set', 'notify_webhook.rotate']);
  assert.deepEqual(notes[0].after, { url: 'https://hooks.lean.vn/bizcity/notify?***', secretChanged: true });
  assert.deepEqual(notes[2].after, { url: 'https://hooks.lean.vn/v2', secretChanged: true });
  assert.ok(a.filter((r) => r.action === 'core.notify-webhook.set').every((r) => typeof r.after_data.input?.ref === 'string'), 'đầu vào của set chỉ còn băm');
  const all = (await admin.query("SELECT coalesce(string_agg(row_to_json(l)::text, '|'), '') j FROM audit_logs l WHERE tenant_id = $1", [t])).rows[0].j;
  const req = (await admin.query("SELECT coalesce(string_agg(coalesce(response::text, ''), '|'), '') j FROM action_requests WHERE tenant_id = $1", [t])).rows[0].j;
  for (const s of seen) {
    assert.equal(all.includes(s), false, 'bí mật không ở audit_logs');
    assert.equal(req.includes(s), false, 'bí mật không ở phản hồi lưu');
  }
  for (const pw of [PW, 'bi-mat-trong-query']) assert.equal(all.includes(pw) || req.includes(pw), false, `${pw.slice(0, 6)}… không lộ`);
});

test('gỡ: xoá URL + bí mật; gỡ lần nữa ⇒ cleared false; xoay khi chưa đặt ⇒ 404', { skip }, async () => {
  const r = await call('POST', '/api/v1/notify/webhook/clear', { token: tok, body: { confirmPassword: PW } });
  assert.equal(r.statusCode, 200, r.body); assert.equal(r.json().data.cleared, true);
  assert.deepEqual(await stored(), { url: null, secret: null });
  assert.deepEqual((await call('GET', '/api/v1/notify/webhook', { token: tok })).json().data, { configured: false, url: null, secretHint: null });
  assert.equal((await call('POST', '/api/v1/notify/webhook/clear', { token: tok, body: {} })).json().data.cleared, false);
  assert.equal((await call('POST', '/api/v1/notify/webhook/rotate', { token: tok, body: {} })).statusCode, 404);
  const ev = (await admin.query("SELECT after_data FROM audit_logs WHERE tenant_id = $1 AND action = 'core.notify-webhook.clear' AND result_ok ORDER BY id LIMIT 1", [t])).rows[0].after_data;
  assert.ok(ev.notes.audit.some((n) => n.action === 'notify_webhook.clear'));
});
