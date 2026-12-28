// [2026-12-28 07:56 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB14-R2: việc ghi qua MCP chỉ chạy khi một NGƯỜI duyệt, trên Postgres thật + xác thực thật
//   (authPlugin, vé phiên Bearer có phiên user_sessions, khoá API thật): tác tử tự duyệt bị từ chối (khoá API; cùng phiên), người khác / đơn vị khác
//   / không quyền bị từ chối, tham số đổi bị từ chối, duyệt lần hai / dùng lại token bị từ chối, đường thuận ghi đúng một lần.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import pg from 'pg';
import { z } from 'zod';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob14_mcp_confirm');
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { authPlugin } = await import('../dist/core/auth.js');
const { registerRoles, registerApiScopes } = await import('../dist/core/roles.js');
const { defineAction, mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext, withRequestContext } = await import('../dist/core/request-context.js');
const { signSession } = await import('../dist/core/security/tokens.js');
const { hashApiKey } = await import('../dist/core/security/password.js');
const { mountMcpRoutes } = await import('../dist/core/mcp.js');
const { db } = await import('../dist/db/client.js');

registerRoles('thu-ob14', [{ key: 'viewer', label: 'Xem', permissions: [] }, { key: 'accountant', label: 'Kế toán', permissions: ['documents:write', 'documents:read'] }]);
registerApiScopes('thu-ob14', { 'thu14:write': ['documents:write'] });

let ghi = [];
const lap = defineAction({
  id: 'thu14.phieu.lap', title: 'Lập phiếu thử', permission: 'documents:write', effect: 'write', idempotency: 'required', sideEffects: ['masterdata'],
  input: z.object({ ten: z.string() }), output: z.object({ ten: z.string() }),
  expose: { http: { method: 'POST', path: '/api/v1/thu14/lap' }, mcp: true, ai: 'propose' },
  async handler(_ctx, i) { ghi.push(i.ten); return { ten: i.ten }; },
});

let app, c, t1, t2, key1;
const sess = {};
before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'ob14-1'); t2 = await themDonVi(url, 'ob14-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [id, t, role] of [[41, t1, 'accountant'], [42, t1, 'accountant'], [43, t1, 'viewer'], [51, t2, 'accountant']]) {
    await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', $4, true)", [id, t, `u${id}@ob14.vn`, role]);
  }
  const raw = `bk_ob14_${randomBytes(12).toString('hex')}`;
  await c.query("INSERT INTO api_keys (tenant_id, name, key_prefix, key_hash, scopes) VALUES ($1, 'tác tử', 'bk_ob14', $2, ARRAY['thu14:write'])", [t1, hashApiKey(raw)]);
  key1 = raw;
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app);
  registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [lap]);
  await mountMcpRoutes(app);
  await app.ready();
});
after(async () => { await app?.close(); await c?.end(); await db.destroy(); });

/** Vé phiên thật có phiên (ssn) — mỗi lần gọi một phiên mới của người `id`. */
async function phien(tid, id, role) {
  const ssn = randomUUID();
  await c.query("INSERT INTO user_sessions (id, tenant_id, user_id, refresh_hash, family_id, expires_at) VALUES ($1, $2, $3, $4, gen_random_uuid(), now() + interval '1 day')", [ssn, tid, id, randomBytes(32).toString('hex')]);
  return withRequestContext({ requestId: `ve-${id}`, correlationId: `ve-${id}` }, () => signSession({ sub: String(id), tid, role, name: `u${id}`, sv: 0, ssn }));
}
const hdr = (who) => (who.key ? { 'x-api-key': who.key } : { authorization: `Bearer ${who.token}` });
let n = 0;
const goi = async (who, args, meta) => (await app.inject({ method: 'POST', url: '/mcp', headers: hdr(who), payload: { jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: 'thu14.phieu.lap', arguments: args, _meta: meta } } })).json().result;
const duyet = (who, body) => app.inject({ method: 'POST', url: '/api/v1/mcp/approve', headers: hdr(who), payload: body });

test('tác tử dùng khoá API: không tự duyệt được; người dùng (phiên) duyệt ⇒ ghi đúng một lần; dùng lại token ⇒ từ chối', { skip }, async () => {
  ghi = [];
  const agent = { key: key1 };
  const p = await goi(agent, { ten: 'K1' });
  assert.equal(p.structuredContent.data.status, 'needs_confirmation');
  const tok = p.structuredContent.data.confirm_token;
  // tác tử gọi lại ngay với token ⇒ chờ người duyệt, KHÔNG ghi
  const cho = await goi(agent, { ten: 'K1' }, { confirm_token: tok });
  assert.equal(cho.structuredContent.data.status, 'awaiting_approval'); assert.equal(cho.structuredContent.complete, false);
  assert.deepEqual(ghi, []);
  // tác tử tự duyệt bằng chính khoá ⇒ 403 (không phải người)
  const tu = await duyet(agent, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K1' } });
  assert.equal(tu.statusCode, 403); assert.equal(tu.json().error.details.reason, 'MCP_CONFIRM_NOT_HUMAN');
  // người không có quyền của action ⇒ 403
  const viewer = { token: await phien(t1, 43, 'viewer') };
  assert.equal((await duyet(viewer, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K1' } })).json().error.details.reason, 'MCP_CONFIRM_NO_PERMISSION');
  // người của đơn vị khác ⇒ không thấy token (404)
  const khac = { token: await phien(t2, 51, 'accountant') };
  const k = await duyet(khac, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K1' } });
  assert.equal(k.statusCode, 404);
  // tham số khác bản xem trước ⇒ 409
  const nguoi = { token: await phien(t1, 41, 'accountant') };
  const doi = await duyet(nguoi, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K2' } });
  assert.equal(doi.statusCode, 409); assert.equal(doi.json().error.details.reason, 'MCP_CONFIRM_ARGS_CHANGED');
  assert.deepEqual(ghi, []);
  // đường thuận
  const d = await duyet(nguoi, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K1' } });
  assert.equal(d.statusCode, 200, d.body);
  assert.equal((await duyet(nguoi, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K1' } })).statusCode, 409, 'duyệt một lần');
  // tác tử đổi tham số sau khi được duyệt ⇒ từ chối
  assert.equal((await goi(agent, { ten: 'K9' }, { confirm_token: tok })).structuredContent.code, 'MCP_CONFIRM_ARGS_CHANGED');
  const ok = await goi(agent, { ten: 'K1' }, { confirm_token: tok });
  assert.equal(ok.structuredContent.data.status, 'done');
  assert.deepEqual(ghi, ['K1']);
  // dùng lại token ⇒ từ chối, không ghi thêm
  assert.equal((await goi(agent, { ten: 'K1' }, { confirm_token: tok })).structuredContent.code, 'MCP_CONFIRM_INVALID');
  // duyệt lại token đã dùng ⇒ 404
  assert.equal((await duyet(nguoi, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'K1' } })).statusCode, 404);
  assert.deepEqual(ghi, ['K1']);
});

test('tác tử dùng phiên của người dùng: cùng phiên không tự duyệt; người khác không duyệt; chính người đó từ phiên khác duyệt được', { skip }, async () => {
  ghi = [];
  const agent = { token: await phien(t1, 41, 'accountant') };
  const p = await goi(agent, { ten: 'U1' });
  const tok = p.structuredContent.data.confirm_token;
  const self = await duyet(agent, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'U1' } });
  assert.equal(self.statusCode, 403); assert.equal(self.json().error.details.reason, 'MCP_CONFIRM_SELF');
  const ke = { token: await phien(t1, 42, 'accountant') };
  const o = await duyet(ke, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'U1' } });
  assert.equal(o.statusCode, 403); assert.equal(o.json().error.details.reason, 'MCP_CONFIRM_OTHER_USER');
  assert.equal((await goi(agent, { ten: 'U1' }, { confirm_token: tok })).structuredContent.data.status, 'awaiting_approval');
  assert.deepEqual(ghi, []);
  const trinhDuyet = { token: await phien(t1, 41, 'accountant') };
  assert.equal((await duyet(trinhDuyet, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'U1' } })).statusCode, 200);
  assert.equal((await goi(agent, { ten: 'U1' }, { confirm_token: tok })).structuredContent.data.status, 'done');
  assert.deepEqual(ghi, ['U1']);
});

test('token hết hạn ⇒ không duyệt được; tác tử không dùng dòng duyệt làm token', { skip }, async () => {
  ghi = [];
  const agent = { key: key1 };
  const tok = (await goi(agent, { ten: 'H1' })).structuredContent.data.confirm_token;
  const nguoi = { token: await phien(t1, 42, 'accountant') };
  assert.equal((await duyet(nguoi, { confirmToken: `approval:${tok}`, tool: 'thu14.phieu.lap', arguments: { ten: 'H1' } })).statusCode, 404);
  await c.query("UPDATE mcp_confirm_tokens SET expires_at = now() - interval '1 second' WHERE jti = $1", [tok]);
  assert.equal((await duyet(nguoi, { confirmToken: tok, tool: 'thu14.phieu.lap', arguments: { ten: 'H1' } })).statusCode, 404);
  assert.equal((await goi(agent, { ten: 'H1' }, { confirm_token: tok })).structuredContent.code, 'MCP_CONFIRM_INVALID');
  assert.deepEqual(ghi, []);
});
