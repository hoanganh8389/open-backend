// [2026-12-29 11:10 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — cổng M2 LEAN-09: chặn lúc chạy ở MỌI lớp (collection, bản ghi, lưu trữ tệp, sự kiện, REST, MCP), không chỉ ở giao diện.
//   Một máy chủ Fastify thật + Postgres thật dưới vai oc_app (RLS đóng khi thiếu đơn vị), đăng nhập thật (POST /api/v1/auth/login, vé Bearer).
//   Cùng MỘT người có vai giới hạn (lean09_scoped: chỉ reports:read, không có documents:*) đi qua từng lớp và bị chặn ở phía máy chủ;
//   người chủ cùng đơn vị là đối chứng dương (cùng đường đi ⇒ được), để một mã chặn không phải do lắp sai.
//   Ô nào test cũ đã chứng minh thì bảng MATRIX trỏ tới đúng tệp + tên test (kiểm tên còn tồn tại); ở đây chỉ thêm ô còn thiếu.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, themDonVi, trongDonVi, skip } from './_csdl.mjs';

process.env.DB_SET_ROLE = 'oc_app';
process.env.JWT_SECRET ??= 'khoa-thu-phien-dang-nhap-32-ky-tu-tro-len';
process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'lean09-'));
const url = await csdlMoi('oc_t_lean09_denial');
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
const { registerRoles } = await import('../dist/core/roles.js');
const { mountMcpRoutes } = await import('../dist/core/mcp.js');
const F = await import('../dist/core/file-links.js');
const U = await import('../dist/core/file-links-upload.js');
const { documents } = await import('../dist/core/documents.js');
const S = await import('../dist/core/events-stream.js');
const D = await import('../dist/core/domain-event-stream.js');
const { sendNotification } = await import('../dist/core/notify.js');
const { emitEvent } = await import('../dist/core/events.js');
const { db } = await import('../dist/db/client.js');
const L = await import('../../../examples/lean-notes/module.mjs');

const SCOPED = 'lean09_scoped';
const LOAI = 'lean09.note.flagged';
const NOTES = '/api/v1/lean/notes';
const PW = { owner: 'Chu-don-vi-A-2026', scoped: 'Vai-gioi-han-A-2026' };

/**
 * Ma trận LEAN-09: lớp × ô. `here` = ô do tệp này chứng minh (tên test bên dưới); `ref` = test cũ đã chứng minh (tệp + tên test, dưới oc_app).
 * Mỗi ô khẳng định PHẢN HỒI CỦA MÁY CHỦ (mã HTTP / mã lỗi / thứ được giao), không bao giờ là giao diện.
 */
const MATRIX = [
  { layer: 'collection', cell: 'list không quyền ⇒ 403 (REST)', here: 'collection + REST' },
  { layer: 'collection', cell: 'get không quyền ⇒ 403 (REST)', here: 'collection + REST' },
  { layer: 'collection', cell: 'mọi thao tác sinh ra đòi đúng quyền của thao tác (runAction)', ref: ['ob03-r2a-access.test.mjs', 'cửa runAction đòi đúng quyền của thao tác'] },
  { layer: 'collection', cell: 'danh sách lọc theo dòng khớp get', ref: ['ob03-r2c-list.test.mjs', 'danh sách khớp get (requireDocument)'] },
  { layer: 'record', cell: 'bản ghi của đơn vị khác ⇒ 404 / không có trong danh sách (REST)', here: 'bản ghi' },
  { layer: 'record', cell: 'luật dòng: chi nhánh khác ⇒ FORBIDDEN, đơn vị khác ⇒ NOT_FOUND', ref: ['ob03-r2b-rows.test.mjs', 'xem: dòng chi nhánh mình'] },
  { layer: 'record', cell: 'sửa sang chi nhánh không có quyền ⇒ FORBIDDEN', ref: ['ob03-r2b-rows.test.mjs', 'sửa: kiểm dòng đã lưu'] },
  { layer: 'storage', cell: 'xin đường dẫn tải không quyền ⇒ 403; tệp đơn vị khác ⇒ 404 (REST)', here: 'lưu trữ' },
  { layer: 'storage', cell: 'tải lên không quyền ⇒ 403, không ghi tệp', here: 'lưu trữ' },
  { layer: 'storage', cell: 'vé sửa ⇒ 403, hết hạn ⇒ 410', ref: ['file-links.test.mjs', 'vé hết hạn ⇒ 410'] },
  { layer: 'storage', cell: 'thu hồi đường dẫn ⇒ 410', ref: ['ob11-upload.test.mjs', 'thu hồi: một đường dẫn'] },
  { layer: 'events', cell: 'luồng sự kiện miền: không quyền ⇒ 403', here: 'sự kiện' },
  { layer: 'events', cell: 'luồng thông báo: tin theo quyền không giao cho người thiếu quyền', here: 'sự kiện' },
  { layer: 'events', cell: 'quyền thu hồi giữa luồng ⇒ ngừng giao (thông báo)', ref: ['ob10-sse.test.mjs', 'quyền tính lại mỗi lần giao'] },
  { layer: 'events', cell: 'quyền thu hồi giữa luồng ⇒ ngừng giao (sự kiện miền)', ref: ['ob10-domain-stream.test.mjs', 'quyền tính lại mỗi lần giao'] },
  { layer: 'api', cell: 'ghi không quyền ⇒ 403, CSDL nguyên vẹn (REST)', here: 'collection + REST' },
  { layer: 'api', cell: 'khách không phiên ⇒ 401 ở mọi lớp', here: 'khách' },
  { layer: 'mcp', cell: 'tools/list không có công cụ người gọi không có quyền', here: 'MCP' },
  { layer: 'mcp', cell: 'tools/call công cụ không quyền ⇒ NOT_FOUND, không chạy', here: 'MCP' },
  { layer: 'mcp', cell: 'tác tử không tự duyệt thao tác ghi', ref: ['ob14-mcp-human-confirm.test.mjs', 'tác tử dùng khoá API: không tự duyệt được'] },
];
const LAYERS = ['collection', 'record', 'storage', 'events', 'api', 'mcp'];

let app, base, admin, tA, tB, noteA, noteB, fileA, fileB, tok = {}, ipSeq = 40;
const call = (method, p, { body, token, key, headers = {} } = {}) => app.inject({
  method, url: p, remoteAddress: `198.51.100.${(ipSeq += 1)}`, ...(body === undefined ? {} : { payload: body }),
  headers: { ...headers, ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}) },
});
const errOf = (r) => ({ status: r.statusCode, code: r.json().error?.code });
const rpc = (token, method, params) => call('POST', '/mcp', { token, body: { jsonrpc: '2.0', id: ++ipSeq, method, params } });
const count = async (sql, args) => Number((await admin.query(sql, args)).rows[0].n);

before(async () => {
  L.registerLeanRoles();
  registerRoles('lean09', [{ key: SCOPED, label: 'Scoped (reports only)', permissions: ['reports:read'] }]);
  D.defineStreamEvent({ type: LOAI, permission: 'documents:read', fields: ['id'] });
  app = Fastify();
  app.setValidatorCompiler(validatorCompiler); app.setSerializerCompiler(serializerCompiler);
  registerRequestContext(app); registerErrorHandler(app);
  await app.register(authPlugin);
  mountActions(app, [...AUTH_ACTIONS, ...L.NOTE_ACTIONS, ...F.FILE_ACTIONS]);
  await F.mountFileLinks(app);
  await U.mountFileUploads(app, { targets: [{ key: 'note', docType: 'lean.note', permission: 'documents:write',
    authorize: async ({ tx, tenantId, id }) => !!(await tx.selectFrom('lean_note').select('id').where('tenant_id', '=', tenantId).where('id', '=', id).executeTakeFirst()) }] });
  await S.mountNotificationStreamRoutes(app, { pollMs: 40, heartbeatMs: 5_000, maxMs: 60_000 });
  await D.mountDomainEventStreamRoutes(app, { pollMs: 40, heartbeatMs: 5_000, maxMs: 60_000 });
  await mountMcpRoutes(app, { name: 'lean09', title: 'LEAN-09' });
  base = await app.listen({ port: 0, host: '127.0.0.1' });
  if (!url) return;
  tA = await themDonVi(url, 'l9-a'); tB = await themDonVi(url, 'l9-b');
  admin = new pg.Client({ connectionString: url }); await admin.connect();
  const add = async (id, t, email, pw, role) => admin.query(
    'INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, password_set_at) VALUES ($1, $2, $3, $3, $4, $5, now())', [id, t, email, await hashPassword(pw), role]);
  await add(1, tA, 'chu@l9.vn', PW.owner, 'owner');
  await add(2, tA, 'gioihan@l9.vn', PW.scoped, SCOPED);
  await add(3, tB, 'chu@l9b.vn', PW.owner, 'owner');
  noteA = (await admin.query("INSERT INTO lean_note (tenant_id, title, created_by) VALUES ($1, 'Của đơn vị A', 'user:1') RETURNING id::text", [tA])).rows[0].id;
  noteB = (await admin.query("INSERT INTO lean_note (tenant_id, title, created_by) VALUES ($1, 'Của đơn vị B', 'user:3') RETURNING id::text", [tB])).rows[0].id;
  const gan = (t, n, s) => trongDonVi(db, t, (trx) => documents.attach(trx, t, `lean.note:${n}`, { fileName: 'ghi-chu.txt', contentType: 'text/plain', data: Buffer.from(s) }, {}, 'user:1'));
  fileA = String((await gan(tA, noteA, 'tệp đơn vị A')).id); fileB = String((await gan(tB, noteB, 'bí mật đơn vị B')).id);
  const login = async (tenantCode, email, password) => {
    const r = await call('POST', '/api/v1/auth/login', { body: { tenantCode, email, password } });
    assert.equal(r.statusCode, 200, r.body); return r.json().data.accessToken;
  };
  tok = { owner: await login('l9-a', 'chu@l9.vn', PW.owner), scoped: await login('l9-a', 'gioihan@l9.vn', PW.scoped) };
});
after(async () => { await app?.close(); await admin?.end(); await db.destroy(); rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

test('ma trận LEAN-09: đủ sáu lớp; mọi ô trỏ test cũ còn tồn tại đúng tên', () => {
  for (const l of LAYERS) assert.ok(MATRIX.some((c) => c.layer === l), `lớp ${l} không có ô nào`);
  for (const c of MATRIX) {
    assert.ok(LAYERS.includes(c.layer), c.layer);
    assert.ok(!!c.here !== !!c.ref, `ô "${c.cell}" phải đúng một trong here / ref`);
    if (c.ref) {
      const src = readFileSync(new URL(`./${c.ref[0]}`, import.meta.url), 'utf8');
      assert.ok(src.includes(`test('${c.ref[1]}`), `${c.ref[0]} không còn test "${c.ref[1]}"`);
      assert.ok(/csdlMoi\(|from '\.\/_workspace\.mjs'/.test(src), `${c.ref[0]} phải chạy trên Postgres thật (csdlMoi / _workspace ⇒ oc_app)`);
    }
  }
  const here = new Set(MATRIX.filter((c) => c.here).map((c) => c.here));
  const self = readFileSync(new URL(import.meta.url), 'utf8');
  for (const h of here) assert.ok(self.includes(`test('LEAN-09 ${h}:`), `thiếu test cho ô "${h}"`);
});

test('LEAN-09 khách: không phiên ⇒ 401 ở collection, lưu trữ, sự kiện, MCP', { skip }, async () => {
  assert.equal((await call('GET', NOTES)).statusCode, 401);
  assert.equal((await call('POST', '/api/v1/files/link', { body: { attachmentId: fileA } })).statusCode, 401);
  assert.equal((await fetch(`${base}/api/v1/events/stream?types=${LOAI}`)).status, 401);
  assert.equal((await fetch(`${base}/api/v1/notifications/stream`)).status, 401);
  assert.equal((await rpc(null, 'tools/list', {})).statusCode, 401);
});

// [2026-12-29 09:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-07 — Silk trust.authorization R01 (SI-02): thao tác trái quyền bị từ chối VÀ không có hiệu ứng (đếm dòng, tiêu đề, archived_at không đổi)
test('LEAN-09 collection + REST: vai giới hạn ⇒ 403 ở list / get / tạo / sửa / lưu trữ; CSDL nguyên vẹn; chủ cùng đường ⇒ được', { skip }, async () => {
  const before0 = await count('SELECT count(*) n FROM lean_note WHERE tenant_id = $1', [tA]);
  assert.deepEqual(errOf(await call('GET', NOTES, { token: tok.scoped })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('GET', `${NOTES}/${noteA}`, { token: tok.scoped })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('POST', NOTES, { token: tok.scoped, key: 'lean09-k-c1', body: { title: 'lén' } })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('PATCH', `${NOTES}/${noteA}`, { token: tok.scoped, key: 'lean09-k-u1', body: { title: 'sửa lén' } })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('POST', `${NOTES}/${noteA}/archive`, { token: tok.scoped, key: 'lean09-k-a1' })), { status: 403, code: 'FORBIDDEN' });
  assert.equal(await count('SELECT count(*) n FROM lean_note WHERE tenant_id = $1', [tA]), before0);
  assert.equal((await admin.query('SELECT title, archived_at FROM lean_note WHERE id = $1', [noteA])).rows[0].title, 'Của đơn vị A');
  assert.equal((await admin.query('SELECT archived_at FROM lean_note WHERE id = $1', [noteA])).rows[0].archived_at, null);
  // đối chứng dương: cùng máy chủ, cùng đường, người có quyền
  assert.equal((await call('GET', NOTES, { token: tok.owner })).statusCode, 200);
  assert.equal((await call('GET', `${NOTES}/${noteA}`, { token: tok.owner })).statusCode, 200);
});

test('LEAN-09 bản ghi: bản ghi của đơn vị khác ⇒ 404 cả với người có đủ quyền; danh sách không lộ', { skip }, async () => {
  assert.deepEqual(errOf(await call('GET', `${NOTES}/${noteB}`, { token: tok.owner })), { status: 404, code: 'NOT_FOUND' });
  assert.deepEqual(errOf(await call('PATCH', `${NOTES}/${noteB}`, { token: tok.owner, key: 'lean09-k-u2', body: { title: 'vượt đơn vị' } })), { status: 404, code: 'NOT_FOUND' });
  const ids = (await call('GET', NOTES, { token: tok.owner })).json().data.data.map((x) => String(x.id));
  assert.ok(ids.includes(noteA) && !ids.includes(noteB), JSON.stringify(ids));
  assert.equal((await admin.query('SELECT title FROM lean_note WHERE id = $1', [noteB])).rows[0].title, 'Của đơn vị B');
});

test('LEAN-09 lưu trữ: không quyền ⇒ không xin được đường dẫn, không tải lên được; tệp đơn vị khác ⇒ 404; chủ ⇒ tải được', { skip }, async () => {
  assert.deepEqual(errOf(await call('POST', '/api/v1/files/link', { token: tok.scoped, body: { attachmentId: fileA } })), { status: 403, code: 'FORBIDDEN' });
  assert.deepEqual(errOf(await call('POST', '/api/v1/files/link', { token: tok.owner, body: { attachmentId: fileB } })), { status: 404, code: 'NOT_FOUND' });
  const files0 = await count('SELECT count(*) n FROM document_attachments', []);
  const fd = new FormData(); fd.set('target', 'note'); fd.set('id', noteA); fd.set('file', new Blob([Buffer.from('chữ lén')], { type: 'text/plain' }), 'len.txt');
  const up = await fetch(`${base}/api/v1/files/upload`, { method: 'POST', body: fd, headers: { authorization: `Bearer ${tok.scoped}` } });
  assert.equal(up.status, 403); assert.equal((await up.json()).error.code, 'FORBIDDEN');
  assert.equal(await count('SELECT count(*) n FROM document_attachments', []), files0, 'bị chặn thì không ghi tệp');
  // đối chứng dương: chủ xin + tải đúng nội dung
  const link = await call('POST', '/api/v1/files/link', { token: tok.owner, body: { attachmentId: fileA } });
  assert.equal(link.statusCode, 200, link.body);
  const dl = await call('GET', link.json().data.url);
  assert.equal(dl.statusCode, 200); assert.equal(dl.body, 'tệp đơn vị A');
});

/** Mở luồng SSE thật, gom sự kiện. */
async function mo(p, token) {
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
  const waitFor = async (pred, ms = 5_000) => { const t0 = Date.now(); while (!pred(events)) { if (Date.now() - t0 > ms) throw new Error(`hết giờ chờ luồng: ${JSON.stringify(events)}`); await new Promise((ok) => setTimeout(ok, 20)); } };
  return { status: res.status, body: res.status === 200 ? null : await res.json(), events, waitFor, stop: async () => { ac.abort(); await done; } };
}

test('LEAN-09 sự kiện: luồng sự kiện miền không quyền ⇒ 403; luồng thông báo không giao tin theo quyền người thiếu quyền', { skip }, async () => {
  const dom = await mo(`/api/v1/events/stream?types=${LOAI}`, tok.scoped);
  assert.equal(dom.status, 403); assert.equal(dom.body.error.code, 'FORBIDDEN');
  const domOwner = await mo(`/api/v1/events/stream?types=${LOAI}`, tok.owner);
  assert.equal(domOwner.status, 200, 'đối chứng dương: chủ đăng ký được');
  const ns = await mo('/api/v1/notifications/stream', tok.scoped);
  const no = await mo('/api/v1/notifications/stream', tok.owner);
  assert.equal(ns.status, 200); assert.equal(no.status, 200);
  await db.transaction().execute(async (trx) => {
    await sendNotification(trx, tA, 'lean09', { to: { permission: 'documents:read' }, title: 'theo quyền documents:read' });
    await sendNotification(trx, tA, 'lean09', { to: { userId: '2' }, title: 'riêng người 2' });
  });
  await db.transaction().execute((trx) => emitEvent(trx, { tenantId: tA, type: LOAI, subject: `note:${noteA}`, source: 'lean09', actor: { kind: 'user', id: '1' }, data: { id: noteA } }));
  const titles = (s) => s.events.filter((e) => e.event === 'notification').map((e) => e.data.title);
  await ns.waitFor((ev) => titles({ events: ev }).includes('riêng người 2'));
  await no.waitFor((ev) => titles({ events: ev }).includes('theo quyền documents:read'));
  await domOwner.waitFor((ev) => ev.some((e) => e.event === 'event' && e.data.type === LOAI));
  assert.deepEqual(titles(ns), ['riêng người 2'], 'người thiếu documents:read chỉ nhận tin riêng của mình');
  await Promise.all([dom, domOwner, ns, no].map((s) => s.stop?.()));
});

test('LEAN-09 MCP: công cụ không quyền không có trong tools/list; gọi thẳng ⇒ NOT_FOUND, không chạy; chủ thấy và đọc được', { skip }, async () => {
  const init = await rpc(tok.scoped, 'initialize', {});
  assert.equal(init.statusCode, 200, init.body);
  const names = (r) => r.json().result.tools.map((t) => t.name);
  const scopedTools = names(await rpc(tok.scoped, 'tools/list', {}));
  assert.ok(!scopedTools.some((n) => n.startsWith('lean.note.')), JSON.stringify(scopedTools));
  const ownerTools = names(await rpc(tok.owner, 'tools/list', {}));
  assert.ok(ownerTools.includes('lean.note.list') && ownerTools.includes('lean.note.get'), JSON.stringify(ownerTools));
  const before0 = await count('SELECT count(*) n FROM lean_note WHERE tenant_id = $1', [tA]);
  for (const [name, args] of [['lean.note.list', {}], ['lean.note.get', { id: noteA }], ['lean.note.create', { title: 'qua MCP' }]]) {
    const r = (await rpc(tok.scoped, 'tools/call', { name, arguments: args })).json().result;
    assert.equal(r.structuredContent.code, 'NOT_FOUND', `${name}: ${JSON.stringify(r)}`);
  }
  assert.equal(await count('SELECT count(*) n FROM lean_note WHERE tenant_id = $1', [tA]), before0);
  const ok = (await rpc(tok.owner, 'tools/call', { name: 'lean.note.get', arguments: { id: noteA } })).json().result;
  assert.equal(ok.structuredContent.success, true, JSON.stringify(ok));
});
