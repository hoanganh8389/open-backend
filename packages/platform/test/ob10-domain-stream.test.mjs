// [2026-12-29 03:47 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10 luồng SSE sự kiện miền (THỬ NGHIỆM, OB-L0 duyệt 2026-12-29) trên HTTP thật (Fastify listen + fetch đọc luồng),
//   xác thực thật (authPlugin + vé phiên Bearer) và Postgres thật (chạy được dưới DB_SET_ROLE=oc_app). Đỏ trước = chưa có luồng (404) / chưa có defineStreamEvent.
//   Ba bảo đảm: (1) khoá ngoài danh sách trắng KHÔNG BAO GIỜ ra luồng, loại chưa khai không ra, đơn vị khác không ra; (2) quyền bị thu hồi giữa luồng ⇒ ngừng giao;
//   (3) con trỏ nối lại (Last-Event-ID = seq) không hổng, không lặp; con trỏ lạ ⇒ reset. Thêm: khoá API ⇒ 403, loại chưa khai ⇒ 400, không quyền ⇒ 403.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob10_domain');
const Fastify = (await import('fastify')).default;
const { registerErrorHandler } = await import('../dist/core/http.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { registerRoles } = await import('../dist/core/roles.js');
const { registerRequestContext, withRequestContext } = await import('../dist/core/request-context.js');
const { signSession } = await import('../dist/core/security/tokens.js');
const { hashApiKey } = await import('../dist/core/security/password.js');
const { emitEvent } = await import('../dist/core/events.js');
const D = await import('../dist/core/domain-event-stream.js');
const { db } = await import('../dist/db/client.js');

registerRoles('thu-domain-sse', [{ key: 'viewer', label: 'Xem', permissions: [] }, { key: 'accountant', label: 'Kế toán', permissions: ['documents:read'] }]);
const LOAI = 'thudomain.hoa-don.da-duyet';
const LOAI_KHAC = 'thudomain.hoa-don.da-xoa';
D.defineStreamEvent({ type: LOAI, permission: 'documents:read', fields: ['so', 'tong'] });

let t1, t2, c, base, key1;
const apps = [];
const ve = (tid, id, role = 'viewer') => withRequestContext({ requestId: `ve-${id}`, correlationId: `ve-${id}` }, () => signSession({ sub: String(id), tid, role, name: `u${id}`, sv: 0 }));

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'dsse-1'); t2 = await themDonVi(url, 'dsse-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [id, t] of [[61, t1], [62, t1], [63, t1], [71, t2]]) await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'viewer', true)", [id, t, `u${id}@dsse.vn`]);
  key1 = `bk_ob10d_${randomBytes(12).toString('hex')}`;
  await c.query("INSERT INTO api_keys (tenant_id, name, key_prefix, key_hash, scopes) VALUES ($1, 'máy', 'bk_ob10d', $2, ARRAY['documents:read'])", [t1, hashApiKey(key1)]);
  const a = Fastify();
  registerRequestContext(a);
  registerErrorHandler(a);
  await a.register(authPlugin);
  await D.mountDomainEventStreamRoutes(a, { pollMs: 40, heartbeatMs: 5_000, maxMs: 60_000 });
  await a.listen({ port: 0, host: '127.0.0.1' });
  apps.push(a);
  base = `http://127.0.0.1:${a.server.address().port}`;
});
after(async () => { for (const a of apps) await a.close(); await c?.end(); await db.destroy(); });

async function mo(token, { cursor, query = '', apiKey } = {}) {
  const ac = new AbortController();
  const headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(apiKey ? { 'x-api-key': apiKey } : {}), ...(cursor ? { 'last-event-id': cursor } : {}) };
  const res = await fetch(`${base}/api/v1/events/stream${query}`, { headers, signal: ac.signal });
  const events = [];
  let ended = false;
  const done = (async () => {
    if (res.status !== 200) return;
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2);
          const e = {};
          for (const line of block.split('\n')) { const m = /^(id|event|data): (.*)$/.exec(line); if (m) e[m[1]] = m[1] === 'data' ? JSON.parse(m[2]) : m[2]; }
          if (e.event) events.push(e);
        }
      }
    } catch { /* bị huỷ */ }
    ended = true;
  })();
  const waitFor = async (pred, ms = 5_000) => {
    const t0 = Date.now();
    while (!pred(events)) { if (Date.now() - t0 > ms) throw new Error(`hết giờ chờ luồng: ${JSON.stringify(events)}`); await new Promise((ok) => setTimeout(ok, 20)); }
  };
  return { status: res.status, body: res.status === 200 ? null : await res.json(), events, waitFor, done, isEnded: () => ended, stop: () => ac.abort() };
}
const phat = (t, type, data) => db.transaction().execute((trx) => emitEvent(trx, { tenantId: t, type, subject: `hd:${data.so ?? 'x'}`, source: 'thudomain', actor: { kind: 'user', id: '61' }, data }));
const ev = (s) => s.events.filter((e) => e.event === 'event');
const nghi = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ready = (s) => s.waitFor((x) => x.some((e) => e.event === 'ready'));

test('khai báo: loại sai khuôn / quyền sai khuôn / fields rỗng, trùng, sai khuôn / khai lại khác ⇒ ném; khai lại y hệt được', () => {
  assert.throws(() => D.defineStreamEvent({ type: 'sai', permission: 'documents:read', fields: ['a'] }));
  assert.throws(() => D.defineStreamEvent({ type: 'a.b.c', permission: 'khongco', fields: ['a'] }));
  assert.throws(() => D.defineStreamEvent({ type: 'a.b.c', permission: 'documents:read', fields: [] }));
  assert.throws(() => D.defineStreamEvent({ type: 'a.b.c', permission: 'documents:read', fields: ['a', 'a'] }));
  assert.throws(() => D.defineStreamEvent({ type: 'a.b.c', permission: 'documents:read', fields: ['a.b'] }));
  assert.throws(() => D.defineStreamEvent({ type: LOAI, permission: 'documents:read', fields: ['so'] }), /định nghĩa khác/);
  assert.doesNotThrow(() => D.defineStreamEvent({ type: LOAI, permission: 'documents:read', fields: ['so', 'tong'] }));
  assert.deepEqual(D.listStreamEvents().map((d) => d.type), [LOAI]);
  assert.deepEqual(D.pickFields({ so: 1, tong: 2, bi_mat: 3, ['__proto__']: 4 }, ['so', 'tong', 'khong_co']), { so: 1, tong: 2 });
});

test('đăng ký: 401 chưa đăng nhập; khoá API (dù có quyền) ⇒ 403; loại chưa khai ⇒ 400; không quyền đọc loại nào ⇒ 403; con trỏ sai ⇒ 400', { skip }, async () => {
  assert.equal((await mo(null)).status, 401);
  const k = await mo(null, { apiKey: key1 });
  assert.equal(k.status, 403, JSON.stringify(k.body));
  const chuaKhai = await mo(await ve(t1, 61, 'accountant'), { query: `?types=${LOAI_KHAC}` });
  assert.equal(chuaKhai.status, 400); assert.equal(chuaKhai.body.error.code, 'VALIDATION_ERROR');
  assert.equal((await mo(await ve(t1, 62, 'viewer'))).status, 403);
  const sai = await mo(await ve(t1, 61, 'accountant'), { query: '?after=abc' });
  assert.equal(sai.status, 400);
});

test('chỉ khoá trong danh sách trắng ra luồng; loại chưa khai và đơn vị khác không ra; nối lại bằng Last-Event-ID không hổng, không lặp', { skip }, async () => {
  const s = await mo(await ve(t1, 61, 'accountant'));
  assert.equal(s.status, 200);
  await ready(s);
  await phat(t1, LOAI, { so: 'HD1', tong: 100, bi_mat: 'mật khẩu', khach: { sdt: '0900' } });
  await phat(t1, LOAI_KHAC, { so: 'HD-X', tong: 1 });
  await phat(t2, LOAI, { so: 'HD-T2', tong: 9 });
  await phat(t1, LOAI, { so: 'HD2', tong: 200 });
  await s.waitFor((x) => ev({ events: x }).length >= 2);
  await nghi(150);
  const got = ev(s);
  assert.deepEqual(got.map((e) => e.data.data), [{ so: 'HD1', tong: 100 }, { so: 'HD2', tong: 200 }]);
  for (const e of got) {
    assert.deepEqual(Object.keys(e.data).sort(), ['data', 'eventId', 'occurredAt', 'type', 'version']);
    assert.equal(e.data.type, LOAI);
    assert.ok(!JSON.stringify(e.data).includes('mật khẩu') && !JSON.stringify(e.data).includes('0900') && !JSON.stringify(e.data).includes('hd:'));
  }
  const last = got.at(-1).id;
  s.stop(); await s.done;

  await phat(t1, LOAI, { so: 'HD3', tong: 300 });
  await phat(t1, LOAI, { so: 'HD4', tong: 400 });
  const r = await mo(await ve(t1, 61, 'accountant'), { cursor: last });
  await r.waitFor((x) => ev({ events: x }).length >= 2);
  await nghi(150);
  assert.deepEqual(ev(r).map((e) => e.data.data.so), ['HD3', 'HD4']);
  assert.ok(BigInt(ev(r)[0].id) > BigInt(last));
  r.stop(); await r.done;

  const lạ = await mo(await ve(t1, 61, 'accountant'), { cursor: '999999999' });
  await lạ.waitFor((x) => x.some((e) => e.event === 'ready'));
  assert.equal(lạ.events[0].event, 'reset');
  assert.equal(lạ.events[0].data.reason, 'cursor_unknown');
  lạ.stop(); await lạ.done;
});

test('quyền tính lại mỗi lần giao: vai bổ sung bị thu hồi giữa luồng ⇒ ngừng giao (luồng vẫn mở)', { skip }, async () => {
  const asg = (await c.query("INSERT INTO user_role_assignments (tenant_id, user_id, role, reason, granted_by) VALUES ($1, 63, 'accountant', 'thử luồng', 'user:1') RETURNING id", [t1])).rows[0].id;
  const s = await mo(await ve(t1, 63, 'viewer'));
  assert.equal(s.status, 200, JSON.stringify(s.body));
  await ready(s);
  await phat(t1, LOAI, { so: 'P1', tong: 1 });
  await s.waitFor((x) => ev({ events: x }).length >= 1);
  await c.query("UPDATE user_role_assignments SET revoked_at = now(), revoked_by = 'user:1', revoke_reason = 'thu hồi thử' WHERE id = $1", [asg]);
  await nghi(120);
  await phat(t1, LOAI, { so: 'P2', tong: 2 });
  await nghi(300);
  assert.deepEqual(ev(s).map((e) => e.data.data.so), ['P1']);
  assert.ok(!s.isEnded());
  s.stop(); await s.done;
});
