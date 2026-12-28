// [2026-12-28 05:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: luồng SSE chuông thông báo trên HTTP thật (Fastify listen + fetch đọc luồng) và Postgres thật:
//   phạm vi lúc đăng ký (401 / 403 khoá API / 400 con trỏ sai / 429 quá số luồng), phạm vi mỗi lần giao (chỉ tin gửi riêng + theo quyền đang có, đúng đơn vị;
//   người nghỉ giữa chừng ⇒ end inactive), con trỏ nối lại Last-Event-ID, hết đời luồng ⇒ end reconnect.
// [2026-12-28 07:32 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2 "có": xác thực thật (authPlugin + vé phiên Bearer). Thêm: quyền bị thu hồi giữa luồng ⇒ ngừng giao
//   tin theo quyền đó; phiên bị thu hồi ⇒ end revoked; vé hết hạn ⇒ end expired; giao dịch ghi xong lệch thứ tự không làm hổng; con trỏ lạ / quá cửa sổ ⇒ event reset.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob10_sse');
const Fastify = (await import('fastify')).default;
const { registerErrorHandler } = await import('../dist/core/http.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { registerRoles } = await import('../dist/core/roles.js');
const { registerRequestContext, withRequestContext } = await import('../dist/core/request-context.js');
const { signSession } = await import('../dist/core/security/tokens.js');
const S = await import('../dist/core/events-stream.js');
const { sendNotification } = await import('../dist/core/notify.js');
const { db } = await import('../dist/db/client.js');

registerRoles('thu-sse', [{ key: 'viewer', label: 'Xem', permissions: [] }, { key: 'accountant', label: 'Kế toán', permissions: ['documents:write'] }]);

let t1, t2, c, base;
const apps = [];
/** Vé phiên thật (Bearer) của người `id`, vai chính `role`. */
const ve = (tid, id, role = 'viewer', opts) => withRequestContext({ requestId: `ve-${id}`, correlationId: `ve-${id}` }, () => signSession({ sub: String(id), tid, role, name: `u${id}`, sv: 0 }, opts));

async function mkApp(opts) {
  const a = Fastify();
  registerRequestContext(a);
  registerErrorHandler(a);
  await a.register(authPlugin);
  await S.mountNotificationStreamRoutes(a, { pollMs: 40, heartbeatMs: 5_000, maxMs: 60_000, ...opts });
  await a.listen({ port: 0, host: '127.0.0.1' });
  apps.push(a);
  return `http://127.0.0.1:${a.server.address().port}`;
}

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'sse-1'); t2 = await themDonVi(url, 'sse-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [id, t] of [[21, t1], [22, t1], [23, t1], [24, t1], [25, t1], [26, t1], [31, t2]]) await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'viewer', true)", [id, t, `u${id}@sse.vn`]);
  base = await mkApp({});
});
after(async () => { for (const a of apps) await a.close(); await c?.end(); await db.destroy(); });

/** Mở luồng; trả { status, events, waitFor(pred), done, stop }. */
async function mo(token, { cursor, query = '', apiKey, at = base } = {}) {
  const ac = new AbortController();
  const headers = { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(apiKey ? { 'x-api-key': apiKey } : {}), ...(cursor ? { 'last-event-id': cursor } : {}) };
  const res = await fetch(`${at}/api/v1/notifications/stream${query}`, { headers, signal: ac.signal });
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
const gui = (t, to, title) => db.transaction().execute((trx) => sendNotification(trx, t, 'sse', { to, title }));
const tin = (s) => s.events.filter((e) => e.event === 'notification').map((e) => e.data.title);
const nghi = (ms) => new Promise((ok) => setTimeout(ok, ms));
const ready = (s) => s.waitFor((ev) => ev.some((e) => e.event === 'ready'));

test('đăng ký: chưa đăng nhập 401, khoá API không phải phiên ⇒ từ chối, con trỏ sai 400', { skip }, async () => {
  assert.equal((await mo(null)).status, 401);
  assert.ok([401, 403].includes((await mo(null, { apiKey: 'bk_khong_co' })).status));
  const sai = await mo(await ve(t1, 21), { query: '?after=abc' });
  assert.equal(sai.status, 400); assert.equal(sai.body.error.code, 'VALIDATION_ERROR');
});

test('giao: chỉ tin gửi riêng + theo quyền đang có, đúng đơn vị; nối lại bằng Last-Event-ID không lặp, không sót', { skip }, async () => {
  const tok = await ve(t1, 21, 'accountant');
  const s = await mo(tok);
  assert.equal(s.status, 200);
  await ready(s);
  const a = await gui(t1, { userId: '21' }, 'A riêng 21');
  await gui(t1, { userId: '22' }, 'B riêng 22');
  const cId = await gui(t1, { permission: 'documents:write' }, 'C theo quyền có');
  await gui(t1, { permission: 'users:write' }, 'D theo quyền không có');
  await gui(t2, { userId: '21' }, 'E đơn vị khác');
  await s.waitFor((ev) => ev.filter((e) => e.event === 'notification').length >= 2);
  await nghi(200);
  assert.deepEqual(tin(s), ['A riêng 21', 'C theo quyền có']);
  assert.deepEqual(s.events.filter((e) => e.event === 'notification').map((e) => e.id), [a, cId], 'id: = id thông báo');
  s.stop(); await s.done;

  // mất kết nối sau A; trong lúc mất có thêm G ⇒ nối lại: C rồi G, không lặp A
  const g = await gui(t1, { userId: '21' }, 'G lúc mất kết nối');
  const lai = await mo(tok, { cursor: a });
  await lai.waitFor((ev) => ev.filter((e) => e.event === 'notification').length >= 2);
  await nghi(150);
  assert.deepEqual(tin(lai), ['C theo quyền có', 'G lúc mất kết nối'], 'nối lại sau A ⇒ C, G');
  assert.equal(lai.events[0].event, 'ready'); assert.equal(lai.events[0].data.cursor, a);
  assert.equal(lai.events.at(-1).id, g);
  lai.stop(); await lai.done;

  const moi = await mo(tok);
  await ready(moi);
  await gui(t1, { userId: '21' }, 'F mới');
  await moi.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  assert.deepEqual(tin(moi), ['F mới'], 'không con trỏ ⇒ không phát lại tin cũ');
  moi.stop(); await moi.done;
});

test('quyền tính lại mỗi lần giao: vai bổ sung bị thu hồi giữa luồng ⇒ ngừng giao tin theo quyền đó (luồng vẫn mở, tin riêng vẫn tới)', { skip }, async () => {
  const asg = (await c.query("INSERT INTO user_role_assignments (tenant_id, user_id, role, reason, granted_by) VALUES ($1, 24, 'accountant', 'thử luồng', 'user:1') RETURNING id", [t1])).rows[0].id;
  const s = await mo(await ve(t1, 24, 'viewer'));
  await ready(s);
  await gui(t1, { permission: 'documents:write' }, 'P1 khi còn quyền');
  await s.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  await c.query("UPDATE user_role_assignments SET revoked_at = now(), revoked_by = 'user:1', revoke_reason = 'thu hồi thử' WHERE id = $1", [asg]);
  await nghi(120);
  await gui(t1, { permission: 'documents:write' }, 'P2 sau khi mất quyền');
  await gui(t1, { userId: '24' }, 'R riêng sau đó');
  await s.waitFor((ev) => ev.filter((e) => e.event === 'notification').length >= 2);
  await nghi(200);
  assert.deepEqual(tin(s), ['P1 khi còn quyền', 'R riêng sau đó']);
  assert.ok(!s.isEnded());
  s.stop(); await s.done;
});

test('phiên bị thu hồi giữa luồng ⇒ end revoked; người bị cho nghỉ ⇒ đóng; không giao tin sau', { skip }, async () => {
  const s = await mo(await ve(t1, 25));
  await ready(s);
  await gui(t1, { userId: '25' }, 'G trước');
  await s.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  await c.query('UPDATE users SET session_version = session_version + 1 WHERE id = 25');
  await gui(t1, { userId: '25' }, 'H sau thu hồi');
  await s.waitFor((ev) => ev.some((e) => e.event === 'end'));
  await s.done;
  assert.deepEqual(tin(s), ['G trước']);
  assert.deepEqual(s.events.at(-1).data, { reason: 'revoked' });

  const n = await mo(await ve(t1, 23));
  await ready(n);
  await c.query('UPDATE users SET is_active = false WHERE id = 23');
  await gui(t1, { userId: '23' }, 'I sau khi nghỉ');
  await n.waitFor((ev) => ev.some((e) => e.event === 'end'));
  await n.done;
  assert.deepEqual(tin(n), []);
  assert.ok(['revoked', 'inactive'].includes(n.events.at(-1).data.reason));
});

test('vé hết hạn giữa luồng ⇒ end expired', { skip }, async () => {
  const s = await mo(await ve(t1, 22, 'viewer', { expiresAtSec: Math.floor(Date.now() / 1000) + 2 }));
  await ready(s);
  await s.waitFor((ev) => ev.some((e) => e.event === 'end'), 6_000);
  assert.deepEqual(s.events.at(-1).data, { reason: 'expired' });
});

test('không hổng: giao dịch ghi xong sau mang id nhỏ hơn ⇒ tin sau bị giữ tới khi tin trước xong, rồi giao đúng thứ tự', { skip }, async () => {
  const s = await mo(await ve(t1, 26));
  await ready(s);
  const dai = new pg.Client({ connectionString: url }); await dai.connect();
  try {
    await dai.query('BEGIN');
    const x = (await dai.query("INSERT INTO notifications (tenant_id, source, title, recipient_user_id) VALUES ($1, 'sse', 'X giao dịch dài', 26) RETURNING id::text", [t1])).rows[0].id;
    const y = await gui(t1, { userId: '26' }, 'Y xong trước');
    assert.ok(BigInt(x) < BigInt(y));
    await nghi(300);
    assert.deepEqual(tin(s), [], 'Y chưa được giao khi X (id nhỏ hơn) còn mở');
    await dai.query('COMMIT');
    await s.waitFor((ev) => ev.filter((e) => e.event === 'notification').length >= 2);
    assert.deepEqual(tin(s), ['X giao dịch dài', 'Y xong trước']);
  } finally { await dai.end(); }
  s.stop(); await s.done;
});

test('con trỏ của đơn vị khác / quá cửa sổ ⇒ event reset tường minh rồi giao từ hiện tại', { skip }, async () => {
  const tok = await ve(t1, 22);
  const khac = await gui(t2, { userId: '31' }, 'của đơn vị 2');
  const s1 = await mo(tok, { cursor: khac });
  await ready(s1);
  assert.equal(s1.events[0].event, 'reset'); assert.equal(s1.events[0].data.reason, 'cursor_unknown');
  s1.stop(); await s1.done;
  const cu = await gui(t1, { userId: '22' }, 'cũ');
  await c.query("UPDATE notifications SET created_at = now() - interval '8 days' WHERE id = $1", [cu]);
  await gui(t1, { userId: '22' }, 'sau cũ');
  const s2 = await mo(tok, { cursor: cu });
  await ready(s2);
  assert.equal(s2.events[0].event, 'reset'); assert.equal(s2.events[0].data.reason, 'cursor_too_old');
  await nghi(150);
  assert.deepEqual(tin(s2), [], 'reset ⇒ không phát lại, client tự tải lại danh sách');
  await gui(t1, { userId: '22' }, 'mới sau reset');
  await s2.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  assert.deepEqual(tin(s2), ['mới sau reset']);
  s2.stop(); await s2.done;
});

test('hết đời luồng ⇒ end reconnect; quá số luồng một người ⇒ 429; đóng thì trả chỗ', { skip }, async () => {
  const b2 = await mkApp({ maxMs: 300 });
  const r = await fetch(`${b2}/api/v1/notifications/stream`, { headers: { authorization: `Bearer ${await ve(t1, 22)}` } });
  const text = await r.text();
  assert.match(text, /event: end\ndata: \{"reason":"reconnect"\}/);

  const tok = await ve(t1, 22);
  const truoc = S.openNotificationStreams();
  const mos = [];
  for (let i = 0; i < S.STREAM_MAX_PER_USER; i++) { const s = await mo(tok); assert.equal(s.status, 200); mos.push(s); }
  const qua = await mo(tok);
  assert.equal(qua.status, 429); assert.equal(qua.body.error.code, 'RATE_LIMITED');
  for (const s of mos) { s.stop(); await s.done; }
  const t0 = Date.now();
  while (S.openNotificationStreams() !== truoc && Date.now() - t0 < 3_000) await nghi(20);
  assert.equal(S.openNotificationStreams(), truoc, 'client đóng ⇒ trả chỗ');
});
