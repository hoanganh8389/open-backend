// [2026-12-28 05:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: luồng SSE chuông thông báo trên HTTP thật (Fastify listen + fetch đọc luồng) và Postgres thật:
//   phạm vi lúc đăng ký (401 / 403 khoá API / 400 con trỏ sai / 429 quá số luồng), phạm vi mỗi lần giao (chỉ tin gửi riêng + theo quyền đang có, đúng đơn vị;
//   người nghỉ giữa chừng ⇒ end inactive), con trỏ nối lại Last-Event-ID, hết đời luồng ⇒ end reconnect.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

const url = await csdlMoi('oc_t_ob10_sse');
const Fastify = (await import('fastify')).default;
const { registerErrorHandler } = await import('../dist/core/http.js');
const S = await import('../dist/core/events-stream.js');
const { sendNotification } = await import('../dist/core/notify.js');
const { db } = await import('../dist/db/client.js');

let t1, t2, c, app, base;
const authOf = (tenantId, id, perms, kind = 'user') => JSON.stringify({ tenantId, actor: `${kind}:${id}`, actorName: `u${id}`, kind, role: null, permissions: perms });

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'sse-1'); t2 = await themDonVi(url, 'sse-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [id, t] of [[21, t1], [22, t1], [23, t1], [31, t2]]) await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'owner', true)", [id, t, `u${id}@sse.vn`]);
  app = Fastify();
  app.decorateRequest('auth', undefined);
  app.addHook('onRequest', async (req) => {
    const h = req.headers['x-test-auth'];
    if (typeof h === 'string') { const a = JSON.parse(h); req.auth = { ...a, permissions: new Set(a.permissions) }; }
  });
  registerErrorHandler(app);
  await S.mountNotificationStreamRoutes(app, { pollMs: 40, heartbeatMs: 5_000, maxMs: 60_000 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app?.close(); await c?.end(); await db.destroy(); });

/** Mở luồng; trả { status, events, waitFor(n|pred), done, stop }. */
async function mo(auth, { cursor, query = '' } = {}) {
  const ac = new AbortController();
  const headers = { ...(auth ? { 'x-test-auth': auth } : {}), ...(cursor ? { 'last-event-id': cursor } : {}) };
  const res = await fetch(`${base}/api/v1/notifications/stream${query}`, { headers, signal: ac.signal });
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

test('đăng ký: chưa đăng nhập 401, khoá API 403, con trỏ sai 400', { skip }, async () => {
  assert.equal((await mo(null)).status, 401);
  assert.equal((await mo(authOf(t1, 9, ['documents:read'], 'apikey'))).status, 403);
  const sai = await mo(authOf(t1, 21, []), { query: '?after=abc' });
  assert.equal(sai.status, 400); assert.equal(sai.body.error.code, 'VALIDATION_ERROR');
});

test('giao: chỉ tin gửi riêng + theo quyền đang có, đúng đơn vị, id tăng dần; nối lại bằng Last-Event-ID không lặp, không sót', { skip }, async () => {
  const s = await mo(authOf(t1, 21, ['documents:write']));
  assert.equal(s.status, 200);
  await s.waitFor((ev) => ev.some((e) => e.event === 'ready'));
  const a = await gui(t1, { userId: '21' }, 'A riêng 21');
  await gui(t1, { userId: '22' }, 'B riêng 22');
  const cId = await gui(t1, { permission: 'documents:write' }, 'C theo quyền có');
  await gui(t1, { permission: 'users:write' }, 'D theo quyền không có');
  await gui(t2, { userId: '21' }, 'E đơn vị khác');
  await s.waitFor((ev) => ev.filter((e) => e.event === 'notification').length >= 2);
  await new Promise((ok) => setTimeout(ok, 200)); // thêm vài lượt thăm dò: không có tin lạ
  assert.deepEqual(tin(s), ['A riêng 21', 'C theo quyền có']);
  assert.deepEqual(s.events.filter((e) => e.event === 'notification').map((e) => e.id), [a, cId], 'id: = id thông báo');
  s.stop(); await s.done;

  const lai = await mo(authOf(t1, 21, ['documents:write']), { cursor: a });
  await lai.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  await new Promise((ok) => setTimeout(ok, 150));
  assert.deepEqual(tin(lai), ['C theo quyền có'], 'nối lại sau A ⇒ chỉ C');
  assert.equal(lai.events[0].event, 'ready'); assert.equal(lai.events[0].data.cursor, a);
  lai.stop(); await lai.done;

  const moi = await mo(authOf(t1, 21, ['documents:write']));
  await moi.waitFor((ev) => ev.some((e) => e.event === 'ready'));
  await gui(t1, { userId: '21' }, 'F mới');
  await moi.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  assert.deepEqual(tin(moi), ['F mới'], 'không con trỏ ⇒ không phát lại tin cũ');
  moi.stop(); await moi.done;
});

test('mỗi lần giao kiểm lại: người dùng bị cho nghỉ giữa chừng ⇒ end inactive, luồng đóng, không giao tin sau', { skip }, async () => {
  const s = await mo(authOf(t1, 23, []));
  await s.waitFor((ev) => ev.some((e) => e.event === 'ready'));
  await gui(t1, { userId: '23' }, 'G trước khi nghỉ');
  await s.waitFor((ev) => ev.some((e) => e.event === 'notification'));
  await c.query('UPDATE users SET is_active = false WHERE id = 23');
  await gui(t1, { userId: '23' }, 'H sau khi nghỉ');
  await s.waitFor((ev) => ev.some((e) => e.event === 'end'));
  await s.done;
  assert.ok(s.isEnded(), 'máy chủ đóng luồng');
  assert.deepEqual(tin(s), ['G trước khi nghỉ']);
  assert.deepEqual(s.events.at(-1).data, { reason: 'inactive' });
});

test('hết đời luồng ⇒ end reconnect; quá số luồng một người ⇒ 429; đóng thì trả chỗ', { skip }, async () => {
  const app2 = Fastify();
  app2.decorateRequest('auth', undefined);
  app2.addHook('onRequest', async (req) => { const a = JSON.parse(req.headers['x-test-auth']); req.auth = { ...a, permissions: new Set(a.permissions) }; });
  registerErrorHandler(app2);
  await S.mountNotificationStreamRoutes(app2, { pollMs: 40, heartbeatMs: 5_000, maxMs: 300 });
  await app2.listen({ port: 0, host: '127.0.0.1' });
  const r = await fetch(`http://127.0.0.1:${app2.server.address().port}/api/v1/notifications/stream`, { headers: { 'x-test-auth': authOf(t1, 22, []) } });
  const text = await r.text();
  assert.match(text, /event: end\ndata: \{"reason":"reconnect"\}/);
  await app2.close();

  const truoc = S.openNotificationStreams();
  const mos = [];
  for (let i = 0; i < S.STREAM_MAX_PER_USER; i++) { const s = await mo(authOf(t1, 22, [])); assert.equal(s.status, 200); mos.push(s); }
  const qua = await mo(authOf(t1, 22, []));
  assert.equal(qua.status, 429); assert.equal(qua.body.error.code, 'RATE_LIMITED');
  for (const s of mos) { s.stop(); await s.done; }
  const t0 = Date.now();
  while (S.openNotificationStreams() !== truoc && Date.now() - t0 < 3_000) await new Promise((ok) => setTimeout(ok, 20));
  assert.equal(S.openNotificationStreams(), truoc, 'client đóng ⇒ trả chỗ');
});
