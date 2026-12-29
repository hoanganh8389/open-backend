// [2026-12-29 03:00 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — LF-10 (M3): bốn dịch vụ chạy CÙNG NHAU trên một collection Lean (examples/lean-notes), không lắp từng mảnh riêng.
//   Một máy chủ Fastify thật (listen + fetch) + Postgres thật dưới vai oc_app + đăng nhập thật (POST /api/v1/auth/login) + runtime sự kiện thật (startEventRuntime, nhịp 1 giây).
//   Chuỗi: chủ tạo ghi chú (Idempotency-Key) ⇒ sự kiện lean.note.changed (outbox, sau commit) ⇒ (1) luồng sự kiện miền giao {id, op} ⇒ (2) subscriber xếp một việc nền
//   (defineJob, khoá theo ghi chú) ⇒ việc chạy, ghi dấu vào ghi chú, phát lf10.note.digested ⇒ (3) quy tắc thông báo gửi trong ứng dụng cho người có documents:write ⇒
//   (4) thông báo tới qua luồng SSE thông báo + GET /api/v1/notifications. Tệp: chủ tải tệp lên ghi chú ⇒ đường dẫn ký tải được ⇒ thu hồi ⇒ 410.
//   Ca âm ở mỗi bước: người đọc (lean_reader) và đơn vị khác. Gửi lặp cùng khoá, sửa ghi chú ⇒ không thêm việc, không thêm thông báo.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, themDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'lf10-'));
const url = await csdlMoi('oc_t_lf10_m3');
if (url) {
  const c0 = new pg.Client({ connectionString: url }); await c0.connect();
  try {
    await c0.query(readFileSync(new URL('../../../examples/lean-notes/migrations/9201_lean_note.sql', import.meta.url), 'utf8'));
    await c0.query('GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO oc_app; GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO oc_app');
  } finally { await c0.end(); }
}
const Fastify = (await import('fastify')).default;
const { validatorCompiler, serializerCompiler } = await import('fastify-type-provider-zod');
const { AUTH_ACTIONS } = await import('../dist/core/auth-actions.js');
const { authPlugin } = await import('../dist/core/auth.js');
const { mountActions } = await import('../dist/core/actions.js');
const { registerErrorHandler } = await import('../dist/core/http.js');
const { registerRequestContext } = await import('../dist/core/request-context.js');
const { hashPassword } = await import('../dist/core/security/password.js');
const F = await import('../dist/core/file-links.js');
const U = await import('../dist/core/file-links-upload.js');
const S = await import('../dist/core/events-stream.js');
const D = await import('../dist/core/domain-event-stream.js');
const E = await import('../dist/core/events.js');
const J = await import('../dist/core/jobs.js');
const N = await import('../dist/core/notify-rules.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const NOTES = '/api/v1/lean/notes';
const CHANGED = 'lean.note.changed';
const DIGESTED = 'lf10.note.digested';
const PW = { owner: 'Chu-don-vi-A-2026', reader: 'Nguoi-doc-A-2026', ownerB: 'Chu-don-vi-B-2026' };

// Việc nền: đánh dấu ghi chú đã xử lý (ghi trong giao dịch giao việc) rồi phát sự kiện cho quy tắc thông báo. Đếm số lần chạy để chứng minh không chạy lặp.
// [2026-12-29 09:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-07 — Silk trust.idempotency R01 (TS-03): lần chạy ĐẦU ghi xong rồi hỏng ⇒ dispatcher thử lại; hiệu ứng (ghim + sự kiện + thông báo) vẫn một
//   Silk trust.effect-uniqueness R01 (DI-02): gửi lặp cùng Idempotency-Key, sửa ghi chú, giao lại ⇒ một bản ghi, một việc có hiệu ứng, một thông báo
const ran = [];
const digest = J.defineJob({
  id: 'lf10.note-digest', module: 'lf10', retry: { maxAttempts: 3, baseDelayMs: 0, maxDelayMs: 0 },
  async handle(ctx, input) {
    ran.push(`${ctx.tenantId}:${input.id}`);
    await ctx.tx.updateTable('lean_note').set({ pinned: true }).where('tenant_id', '=', ctx.tenantId).where('id', '=', input.id).execute();
    await ctx.emit(DIGESTED, { id: input.id }, { subject: `lean.note:${input.id}` });
    if (ran.length === 1) throw new Error('lf10: hỏng sau khi ghi (lần đầu)');
  },
});
// Subscriber: chỉ ghi chú MỚI xếp việc; khoá = id ghi chú ⇒ giao lại / gửi lặp không xếp việc thứ hai.
const onCreate = E.defineSubscriber({
  id: 'lf10.on-note-created', module: 'lf10', on: [CHANGED],
  async handle(ctx, e) {
    const d = e.data;
    if (d.op !== 'create') return;
    await digest.enqueue(ctx.tx, { tenantId: ctx.tenantId, data: { id: String(d.id) }, key: String(d.id), subject: `lean.note:${d.id}` });
  },
});
const rule = N.defineNotificationRule({
  id: 'lf10.note-ready', module: 'lf10', on: DIGESTED, to: { permission: 'documents:write' },
  title: 'Note ready', body: (e) => `note ${e.data.id}`, link: (e) => `/notes/${e.data.id}`, channels: ['in_app'],
});

let app, base, admin, tA, tB, stopEvents, tok = {}, ipSeq = 60;
const req = async (method, p, { body, token, key } = {}) => {
  const r = await fetch(`${base}${p}`, {
    method, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}), 'x-forwarded-for': `198.51.100.${(ipSeq += 1)}` },
  });
  const text = await r.text();
  return { status: r.status, body: text ? JSON.parse(text) : null };
};
const count = async (sql, args) => Number((await admin.query(sql, args)).rows[0].n);
const until = async (what, pred, ms = 15_000) => { const t0 = Date.now(); for (;;) { const v = await pred(); if (v) return v; if (Date.now() - t0 > ms) throw new Error(`hết giờ chờ: ${what}`); await new Promise((ok) => setTimeout(ok, 100)); } };

/** Mở luồng SSE thật, gom sự kiện. */
async function stream(p, token) {
  const ac = new AbortController();
  const res = await fetch(`${base}${p}`, { headers: { authorization: `Bearer ${token}` }, signal: ac.signal });
  const events = [];
  const done = (async () => {
    if (res.status !== 200) return;
    const dec = new TextDecoder(); let buf = '';
    try {
      for await (const chunk of res.body) {
        buf += dec.decode(chunk, { stream: true });
        let i;
        while ((i = buf.indexOf('\n\n')) >= 0) {
          const block = buf.slice(0, i); buf = buf.slice(i + 2); const e = {};
          for (const line of block.split('\n')) { const m = /^(id|event|data): (.*)$/.exec(line); if (m) e[m[1]] = m[1] === 'data' ? JSON.parse(m[2]) : m[2]; }
          if (e.event) events.push(e);
        }
      }
    } catch { /* bị huỷ */ }
  })();
  return { status: res.status, body: res.status === 200 ? null : await res.json(), events, stop: async () => { ac.abort(); await done; } };
}
const upload = async (token, id, text = 'nội dung đính kèm') => {
  const fd = new FormData();
  fd.set('target', 'note'); fd.set('id', String(id));
  fd.set('file', new Blob([Buffer.from(text)], { type: 'text/plain' }), 'ghi-chu.txt');
  const r = await fetch(`${base}/api/v1/files/upload`, { method: 'POST', body: fd, headers: token ? { authorization: `Bearer ${token}` } : {} });
  return { status: r.status, body: await r.json() };
};

before(async () => {
  L.registerLeanRoles();
  D.defineStreamEvent({ type: CHANGED, permission: 'documents:read', fields: ['id', 'op'] });
  E.registerSubscribers([onCreate, ...rule]);
  J.registerJobs([digest]);
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...L.NOTE_ACTIONS, ...F.FILE_ACTIONS, N.notifyMineAction]);
  await F.mountFileLinks(app);
  await U.mountFileUploads(app, { targets: [{ key: 'note', docType: 'lean.note', permission: 'documents:write',
    authorize: async ({ tx, tenantId, id }) => !!(await tx.selectFrom('lean_note').select('id').where('tenant_id', '=', tenantId).where('id', '=', id).executeTakeFirst()) }] });
  await S.mountNotificationStreamRoutes(app, { pollMs: 50, heartbeatMs: 5_000, maxMs: 60_000 });
  await D.mountDomainEventStreamRoutes(app, { pollMs: 50, heartbeatMs: 5_000, maxMs: 60_000 });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${app.server.address().port}`;
  if (!url) return;
  stopEvents = E.startEventRuntime(app.log);
  tA = await themDonVi(url, 'lf10-a'); tB = await themDonVi(url, 'lf10-b');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const add = async (id, t, email, pw, role) => admin.query(
    'INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t, email, await hashPassword(pw), role]);
  await add(1, tA, 'chu@lf10.vn', PW.owner, 'owner');
  await add(2, tA, 'doc@lf10.vn', PW.reader, L.READER_ROLE);
  await add(3, tB, 'chu@lf10b.vn', PW.ownerB, 'owner');
  const login = async (tenantCode, email, password) => {
    const r = await req('POST', '/api/v1/auth/login', { body: { tenantCode, email, password } });
    assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.data.accessToken;
  };
  tok = { owner: await login('lf10-a', 'chu@lf10.vn', PW.owner), reader: await login('lf10-a', 'doc@lf10.vn', PW.reader), ownerB: await login('lf10-b', 'chu@lf10b.vn', PW.ownerB) };
});
after(async () => { await stopEvents?.(); await app?.close(); await admin?.end(); await db.destroy(); rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

test('LF-10 M3: tạo ghi chú ⇒ luồng sự kiện miền ⇒ việc nền (một lần) ⇒ thông báo trong ứng dụng qua SSE; người đọc và đơn vị khác không nhận gì ngoài phần của mình', { skip }, async () => {
  const s = {
    domOwner: await stream(`/api/v1/events/stream?types=${CHANGED}`, tok.owner),
    domReader: await stream(`/api/v1/events/stream?types=${CHANGED}`, tok.reader),
    domB: await stream(`/api/v1/events/stream?types=${CHANGED}`, tok.ownerB),
    notOwner: await stream('/api/v1/notifications/stream', tok.owner),
    notReader: await stream('/api/v1/notifications/stream', tok.reader),
    notB: await stream('/api/v1/notifications/stream', tok.ownerB),
  };
  try {
    for (const [k, v] of Object.entries(s)) assert.equal(v.status, 200, `${k}: ${JSON.stringify(v.body)}`);
    // Người đọc không ghi được: không tạo ghi chú, không có sự kiện nào phát ra.
    const denied = await req('POST', NOTES, { token: tok.reader, key: 'lf10-k-reader', body: { title: 'Không được' } });
    assert.equal(denied.status, 403);
    const created = await req('POST', NOTES, { token: tok.owner, key: 'lf10-k-0001', body: { title: 'Ghi chú M3' } });
    assert.equal(created.status, 200, JSON.stringify(created.body));
    const id = String(created.body.data.id);
    const again = await req('POST', NOTES, { token: tok.owner, key: 'lf10-k-0001', body: { title: 'Ghi chú M3' } });
    assert.equal(String(again.body.data.id), id, 'gửi lặp cùng khoá trả cùng bản ghi');

    // (1) luồng sự kiện miền: chủ và người đọc (có documents:read) nhận {id, op} — chỉ các trường đã khai; đơn vị khác không nhận.
    const isCreate = (e) => e.event === 'event' && e.data.type === CHANGED && String(e.data.data?.id) === id && e.data.data?.op === 'create';
    await until('sự kiện miền tới chủ', () => s.domOwner.events.some(isCreate));
    await until('sự kiện miền tới người đọc', () => s.domReader.events.some(isCreate));
    const ev = s.domOwner.events.find(isCreate);
    assert.deepEqual(Object.keys(ev.data.data).sort(), ['id', 'op'], 'chỉ trường trong danh sách trắng');

    // (2) việc nền chạy đúng một lần, ghi trong đơn vị A.
    await until('việc nền chạy', async () => (await count('SELECT count(*) n FROM lean_note WHERE tenant_id = $1 AND id = $2 AND pinned', [tA, id])) === 1);
    // (3)+(4) thông báo: chủ (documents:write) nhận qua SSE và qua GET /api/v1/notifications; người đọc không.
    const isReady = (e) => e.event === 'notification' && e.data.title === 'Note ready' && e.data.link === `/notes/${id}`;
    await until('thông báo tới chủ qua SSE', () => s.notOwner.events.some(isReady));
    const mine = await req('GET', '/api/v1/notifications', { token: tok.owner });
    assert.equal(mine.status, 200, JSON.stringify(mine.body));
    assert.equal(mine.body.data.items.filter((x) => x.title === 'Note ready').length, 1);
    const readerMine = await req('GET', '/api/v1/notifications', { token: tok.reader });
    assert.equal(readerMine.status, 200);
    assert.equal(readerMine.body.data.items.filter((x) => x.title === 'Note ready').length, 0, 'người đọc không có documents:write ⇒ không nhận');

    // Sửa ghi chú: có sự kiện update, nhưng không xếp việc mới, không thông báo mới.
    const upd = await req('PATCH', `${NOTES}/${id}`, { token: tok.owner, key: 'lf10-k-0002', body: { title: 'Đã sửa' } });
    assert.equal(upd.status, 200, JSON.stringify(upd.body));
    await until('sự kiện update tới chủ', () => s.domOwner.events.some((e) => e.event === 'event' && String(e.data.data?.id) === id && e.data.data?.op === 'update'));
    await until('outbox đã giao hết', async () => (await count("SELECT count(*) n FROM event_deliveries WHERE tenant_id = $1 AND status = 'pending'", [tA])) === 0);
    assert.deepEqual(ran, [`${tA}:${id}`, `${tA}:${id}`], 'lần đầu hỏng sau khi ghi ⇒ thử lại đúng một lần, không xếp việc thứ hai');
    const del = (await admin.query("SELECT status, attempts FROM event_deliveries WHERE tenant_id = $1 AND consumer = 'lf10.note-digest'", [tA])).rows;
    assert.deepEqual(del.map((d) => [d.status, Number(d.attempts)]), [['done', 2]], 'một việc giao, hai lượt, xong');
    assert.equal(await count('SELECT count(*) n FROM event_outbox WHERE tenant_id = $1 AND type = $2', [tA, DIGESTED]), 1, 'lần hỏng rollback cả sự kiện con: một sự kiện digested');
    assert.equal(await count("SELECT count(*) n FROM notifications WHERE tenant_id = $1 AND title = 'Note ready'", [tA]), 1, 'một thông báo, không lặp');

    // Đơn vị khác: không sự kiện, không thông báo; người đọc không có thông báo nào.
    assert.equal(s.domB.events.filter((e) => e.event === 'event').length, 0, JSON.stringify(s.domB.events));
    assert.equal(s.notB.events.filter((e) => e.event === 'notification').length, 0);
    assert.equal(s.notReader.events.filter((e) => e.event === 'notification').length, 0);
  } finally { await Promise.all(Object.values(s).map((x) => x.stop())); }
});

test('LF-10 M3: tệp của ghi chú — chủ tải lên ⇒ tải về được ⇒ thu hồi ⇒ 410; người đọc 403, đơn vị khác 404, khách 401, không ghi tệp', { skip }, async () => {
  const created = await req('POST', NOTES, { token: tok.owner, key: 'lf10-k-file1', body: { title: 'Có tệp' } });
  assert.equal(created.status, 200);
  const id = String(created.body.data.id);
  const before0 = await count('SELECT count(*) n FROM document_attachments WHERE tenant_id = $1', [tA]);
  assert.equal((await upload(null, id)).status, 401);
  const r = await upload(tok.reader, id);
  assert.equal(r.status, 403, JSON.stringify(r.body));
  const b = await upload(tok.ownerB, id);
  assert.equal(b.status, 404, JSON.stringify(b.body));
  assert.equal(await count('SELECT count(*) n FROM document_attachments WHERE tenant_id = $1', [tA]), before0, 'bị chặn ⇒ không ghi tệp');
  const ok = await upload(tok.owner, id, 'tệp của chủ');
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const link = ok.body.data.link;
  const dl = await fetch(`${base}${link.url}`);
  assert.equal(dl.status, 200);
  assert.equal(Buffer.from(await dl.arrayBuffer()).toString(), 'tệp của chủ');
  const rv = await req('POST', '/api/v1/files/link/revoke', { token: tok.reader, body: { attachmentId: ok.body.data.attachment.id, linkId: link.linkId } });
  assert.equal(rv.status, 403, 'người đọc không thu hồi được');
  const rvB = await req('POST', '/api/v1/files/link/revoke', { token: tok.ownerB, body: { attachmentId: ok.body.data.attachment.id, linkId: link.linkId } });
  assert.equal(rvB.status, 404, 'đơn vị khác không thấy tệp');
  assert.equal((await fetch(`${base}${link.url}`)).status, 200, 'thu hồi bị từ chối ⇒ đường dẫn còn dùng được');
  const rvOk = await req('POST', '/api/v1/files/link/revoke', { token: tok.owner, body: { attachmentId: ok.body.data.attachment.id, linkId: link.linkId } });
  assert.equal(rvOk.status, 200, JSON.stringify(rvOk.body));
  assert.equal((await fetch(`${base}${link.url}`)).status, 410);
});
