// [2026-12-28 07:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB11-R2: tải tệp lên có kiểm quyền trên HTTP thật (Fastify listen + fetch multipart) và Postgres thật:
//   khách / thiếu quyền / đơn vị khác bị từ chối; tệp quá cỡ, kiểu không cho phép (đoán theo byte, không tin header) bị từ chối; hết hạn mức đơn vị
//   ⇒ FILE_QUOTA_EXCEEDED (cả khi tải song song); thu hồi đường dẫn ký (một / tất cả) ⇒ 410; đường thuận: tải lên ⇒ tải về bằng đường dẫn ký.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { csdlMoi, themDonVi, nguoi, skip } from './_csdl.mjs';

process.env.DATA_DIR = mkdtempSync(path.join(tmpdir(), 'ob11-'));
const url = await csdlMoi('oc_t_ob11_upload');
const Fastify = (await import('fastify')).default;
const { registerErrorHandler } = await import('../dist/core/http.js');
const F = await import('../dist/core/file-links.js');
const U = await import('../dist/core/file-links-upload.js');
const { runAction } = await import('../dist/core/actions.js');
const { db } = await import('../dist/db/client.js');

let t1, t2, c, app, base;
const authOf = (tenantId, id, perms) => JSON.stringify({ tenantId, actor: `user:${id}`, actorName: `u${id}`, kind: 'user', role: null, permissions: perms });
const PNG = (n = 40) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(n - 8, 7)]);
const userExists = async ({ tx, tenantId, id }) => !!(await tx.selectFrom('users').select('id').where('tenant_id', '=', tenantId).where('id', '=', id).executeTakeFirst());

before(async () => {
  if (!url) return;
  t1 = await themDonVi(url, 'up-1'); t2 = await themDonVi(url, 'up-2');
  c = new pg.Client({ connectionString: url }); await c.connect();
  for (const [id, t] of [[21, t1], [22, t1], [31, t2]]) await c.query("INSERT INTO users (id, tenant_id, email, full_name, password_hash, role, is_active) VALUES ($1, $2, $3, $3, 'x', 'owner', true)", [id, t, `u${id}@up.vn`]);
  app = Fastify();
  app.decorateRequest('auth', undefined);
  app.addHook('onRequest', async (req) => {
    const h = req.headers['x-test-auth'];
    if (typeof h === 'string') { const a = JSON.parse(h); req.auth = { ...a, permissions: new Set(a.permissions) }; }
  });
  registerErrorHandler(app);
  await F.mountFileLinks(app);
  await U.mountFileUploads(app, {
    quotaBytes: 100_000,
    targets: [
      { key: 'avatar', docType: 'thu.anh', permission: 'documents:write', allow: ['image/png', 'image/jpeg'], maxBytes: 1024, authorize: userExists },
      { key: 'hoso', docType: 'thu.hoso', permission: 'documents:write', authorize: userExists },
    ],
  });
  await app.listen({ port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${app.server.address().port}`;
});
after(async () => { await app?.close(); await c?.end(); await db.destroy(); rmSync(process.env.DATA_DIR, { recursive: true, force: true }); });

/** Gửi multipart thật; header kiểu tệp của "trình duyệt" do người gọi chọn (để chứng minh không tin nó). */
async function tai(auth, { target = 'avatar', id = '21', name = 'anh.png', type = 'image/png', data = PNG() } = {}) {
  const fd = new FormData();
  fd.set('target', target); fd.set('id', id);
  fd.set('file', new Blob([data], { type }), name);
  const res = await fetch(`${base}/api/v1/files/upload`, { method: 'POST', body: fd, headers: auth ? { 'x-test-auth': auth } : {} });
  return { status: res.status, body: await res.json() };
}
const thuHoi = async (auth, body) => { const r = await fetch(`${base}/api/v1/files/link/revoke`, { method: 'POST', headers: { 'content-type': 'application/json', ...(auth ? { 'x-test-auth': auth } : {}) }, body: JSON.stringify(body) }); return { status: r.status, body: await r.json() }; };
const taiVe = async (u) => { const r = await fetch(`${base}${u}`); return { status: r.status, bytes: Buffer.from(await r.arrayBuffer()), headers: r.headers }; };
const W1 = () => authOf(t1, 21, ['documents:write', 'documents:read']);

test('đường thuận: PNG ⇒ 201, kiểu lưu theo byte (header trình duyệt nói text/html bị bỏ qua), tải về bằng đường dẫn ký đúng từng byte', { skip }, async () => {
  const data = PNG(300);
  const r = await tai(W1(), { type: 'text/html', data });
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.data.attachment.contentType, 'image/png');
  assert.equal(r.body.data.attachment.sizeBytes, 300);
  assert.match(r.body.data.link.url, /^\/api\/v1\/files\/dl\?t=/);
  assert.match(r.body.data.link.linkId, /^[A-Za-z0-9_-]{16}$/);
  const d = await taiVe(r.body.data.link.url);
  assert.equal(d.status, 200);
  assert.ok(d.bytes.equals(data));
  const a = (await c.query("SELECT action FROM audit_logs WHERE tenant_id = $1 AND object_id = $2 ORDER BY id", [t1, r.body.data.attachment.id])).rows.map((x) => x.action);
  assert.deepEqual(a.filter((x) => x.startsWith('file.')), ['file.upload', 'file.link', 'file.download']);
});

test('từ chối: khách 401, thiếu quyền 403, đích lạ 400, đơn vị khác 404 (cả tải lên lẫn thu hồi)', { skip }, async () => {
  assert.equal((await tai(null)).status, 401);
  assert.equal((await tai(authOf(t1, 22, ['documents:read']))).status, 403);
  const la = await tai(W1(), { target: 'khong-co' });
  assert.equal(la.status, 400); assert.equal(la.body.error.details.reason, 'FILE_TARGET_UNKNOWN');
  // người đơn vị 2 (đủ quyền) gắn tệp vào bản ghi 21 của đơn vị 1 ⇒ như không có
  assert.equal((await tai(authOf(t2, 31, ['documents:write']), { id: '21' })).status, 404);
  const mine = await tai(W1(), { data: PNG(50) });
  assert.equal(mine.status, 201);
  const r = await thuHoi(authOf(t2, 31, ['documents:write']), { attachmentId: mine.body.data.attachment.id });
  assert.equal(r.status, 404);
  assert.equal((await thuHoi(authOf(t1, 22, ['documents:read']), { attachmentId: mine.body.data.attachment.id })).status, 403);
  assert.equal((await thuHoi(null, { attachmentId: mine.body.data.attachment.id })).status, 401);
  assert.equal((await taiVe(mine.body.data.link.url)).status, 200, 'thu hồi bị từ chối thì đường dẫn vẫn dùng được');
});

test('quá cỡ ⇒ 413 FILE_TOO_LARGE; kiểu không cho phép (xét nội dung) ⇒ 415 FILE_TYPE_NOT_ALLOWED; không ghi tệp nào', { skip }, async () => {
  const before = Number((await c.query('SELECT count(*) FROM document_attachments WHERE tenant_id = $1', [t1])).rows[0].count);
  const to = await tai(W1(), { data: PNG(2048) });
  assert.equal(to.status, 413); assert.equal(to.body.error.code, 'FILE_TOO_LARGE'); assert.equal(to.body.error.details.maxBytes, 1024);
  const cases = [
    { name: 'gia.png', type: 'image/png', data: Buffer.from('<html><script>alert(1)</script></html>') }, // HTML giả PNG
    { name: 'anh.svg', type: 'image/png', data: Buffer.from('<?xml version="1.0"?><svg onload="alert(1)"/>') },
    { name: 'hop-dong.pdf', type: 'image/png', data: Buffer.from('%PDF-1.4 thu') }, // PDF thật nhưng đích ảnh chỉ nhận png/jpeg
    { name: 'a.png', type: 'image/png', data: Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]) }, // tệp chạy Windows
    { target: 'hoso', name: 'x.zip', type: 'application/zip', data: Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]) },
  ];
  for (const k of cases) {
    const r = await tai(W1(), k);
    assert.equal(r.status, 415, `${k.name}: ${JSON.stringify(r.body)}`);
    assert.equal(r.body.error.code, 'FILE_TYPE_NOT_ALLOWED');
  }
  // đích hồ sơ nhận PDF / chữ
  assert.equal((await tai(W1(), { target: 'hoso', name: 'hd.pdf', type: 'application/octet-stream', data: Buffer.from('%PDF-1.4 hoso') })).status, 201);
  const after = Number((await c.query('SELECT count(*) FROM document_attachments WHERE tenant_id = $1', [t1])).rows[0].count);
  assert.equal(after, before + 1);
});

test('hạn mức đơn vị: vượt ⇒ 413 FILE_QUOTA_EXCEEDED (mã ổn định, kèm số đã dùng); gửi lại tệp đã có không tính thêm; đơn vị khác không bị ảnh hưởng; song song chỉ lọt một', { skip }, async () => {
  const used = Number((await c.query('SELECT coalesce(sum(size_bytes),0) AS s FROM document_attachments WHERE tenant_id = $1 AND archived_at IS NULL', [t1])).rows[0].s);
  await c.query(`UPDATE tenants SET settings = jsonb_set(COALESCE(settings,'{}'::jsonb), '{file_links}', COALESCE(settings->'file_links','{}'::jsonb) || $2::jsonb, true) WHERE id = $1`, [t1, JSON.stringify({ quota_bytes: used + 600 })]);
  const okA = await tai(W1(), { data: PNG(500) });
  assert.equal(okA.status, 201);
  const het = await tai(W1(), { data: PNG(501) });
  assert.equal(het.status, 413); assert.equal(het.body.error.code, 'FILE_QUOTA_EXCEEDED');
  assert.deepEqual({ ...het.body.error.details, usedBytes: undefined }, { reason: 'FILE_QUOTA_EXCEEDED', usedBytes: undefined, quotaBytes: used + 600, fileBytes: 501 });
  assert.equal(het.body.error.details.usedBytes, used + 500);
  const lai = await tai(W1(), { data: PNG(500) });
  assert.equal(lai.status, 201); assert.equal(lai.body.data.attachment.created, false);
  assert.equal((await tai(authOf(t2, 31, ['documents:write']), { id: '31', data: PNG(900) })).status, 201, 'đơn vị 2 vẫn theo hạn mức mặc định');
  // song song: còn 100 byte, hai tệp 80 byte cùng lúc ⇒ đúng một 201
  await c.query(`UPDATE tenants SET settings = jsonb_set(settings, '{file_links,quota_bytes}', $2::jsonb) WHERE id = $1`, [t1, String(used + 600)]);
  //   Giữ khoá bảng (chặn INSERT, không chặn SELECT) để cả hai yêu cầu cùng đọc "còn chỗ" rồi cùng chờ ghi — không có khoá theo đơn vị thì cả hai lọt.
  await c.query('BEGIN'); await c.query('LOCK TABLE document_attachments IN SHARE ROW EXCLUSIVE MODE');
  const pp = Promise.all([tai(W1(), { data: PNG(80) }), tai(W1(), { data: Buffer.concat([PNG(70), Buffer.alloc(10, 9)]) })]);
  await new Promise((ok) => setTimeout(ok, 600));
  await c.query('COMMIT');
  const p = await pp;
  assert.equal(p.filter((x) => x.status === 201).length, 1, JSON.stringify(p.map((x) => x.status)));
  assert.equal(p.filter((x) => x.status === 413).length, 1);
  await c.query(`UPDATE tenants SET settings = settings #- '{file_links,quota_bytes}' WHERE id = $1`, [t1]);
});

test('thu hồi: một đường dẫn ⇒ chỉ nó 410; cả tệp ⇒ mọi đường dẫn đã cấp 410, đường dẫn cấp sau vẫn dùng được; tệp đã gỡ ⇒ 404', { skip }, async () => {
  const up = await tai(W1(), { data: PNG(64) });
  assert.equal(up.status, 201);
  const attId = up.body.data.attachment.id;
  const link2 = (await runAction(F.filesLinkAction, { attachmentId: attId }, { auth: nguoi(t1, 21, 'documents:read'), requestId: 'ob11-l2' })).data;
  assert.equal((await taiVe(up.body.data.link.url)).status, 200);
  const r1 = await thuHoi(W1(), { attachmentId: attId, linkId: up.body.data.link.linkId });
  assert.equal(r1.status, 200); assert.equal(r1.body.data.revoked, 'link');
  const g = await taiVe(up.body.data.link.url);
  assert.equal(g.status, 410);
  assert.equal(JSON.parse(g.bytes.toString()).error.details.reason, 'FILE_LINK_REVOKED');
  assert.equal((await taiVe(link2.url)).status, 200, 'đường dẫn khác của cùng tệp chưa bị thu hồi');
  assert.equal((await thuHoi(W1(), { attachmentId: attId })).body.data.revoked, 'all');
  assert.equal((await taiVe(link2.url)).status, 410);
  await new Promise((ok) => setTimeout(ok, 5));
  const link3 = (await runAction(F.filesLinkAction, { attachmentId: attId }, { auth: nguoi(t1, 21, 'documents:read'), requestId: 'ob11-l3' })).data;
  assert.equal((await taiVe(link3.url)).status, 200, 'cấp sau mốc thu hồi ⇒ dùng được');
  assert.equal((await thuHoi(W1(), { attachmentId: attId, linkId: 'sai' })).status, 400);
  const s = (await c.query("SELECT settings->'file_links' AS v FROM tenants WHERE id = $1", [t1])).rows[0].v;
  assert.ok(s.revoked[up.body.data.link.linkId] > 0 && s.before[attId] > 0, 'ghi ở tenants.settings.file_links');
  await c.query('UPDATE document_attachments SET archived_at = now() WHERE id = $1', [attId]);
  assert.equal((await taiVe(link3.url)).status, 404);
});

test('đoán kiểu + bộ đọc multipart (thuần)', () => {
  assert.equal(U.sniffUploadType(PNG(), 'x.bin'), 'image/png');
  assert.equal(U.sniffUploadType(Buffer.from([0xff, 0xd8, 0xff, 0xe0]), 'a'), 'image/jpeg');
  assert.equal(U.sniffUploadType(Buffer.from('GIF89a..'), 'a'), 'image/gif');
  assert.equal(U.sniffUploadType(Buffer.from('a,b\n1,2'), 'bang.csv'), 'text/csv');
  assert.equal(U.sniffUploadType(Buffer.from('xin chào'), 'ghi.txt'), 'text/plain');
  assert.equal(U.sniffUploadType(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'bao-cao.xlsx'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(U.sniffUploadType(Buffer.from([0x50, 0x4b, 0x03, 0x04]), 'x.jar'), null);
  assert.equal(U.sniffUploadType(Buffer.from([0xc3, 0x28]), 'x.txt'), null, 'UTF-8 hỏng');
  assert.equal(U.sniffUploadType(Buffer.from('  <!DOCTYPE html><p>'), 'x.txt'), null);
  const body = Buffer.from('--B\r\ncontent-disposition: form-data; name="target"\r\n\r\navatar\r\n--B\r\ncontent-disposition: form-data; name="file"; filename="a.txt"\r\ncontent-type: text/plain\r\n\r\nhi\r\n--B--\r\n');
  const p = U.parseMultipart(body, 'multipart/form-data; boundary=B');
  assert.deepEqual(p.map((x) => [x.name, x.fileName, x.data.toString()]), [['target', undefined, 'avatar'], ['file', 'a.txt', 'hi']]);
  assert.equal(U.parseMultipart(Buffer.from('--B\r\nx'), 'multipart/form-data; boundary=B'), null);
  assert.equal(U.parseMultipart(body, 'multipart/form-data'), null);
});

test('khai báo đích sai ⇒ lỗi lúc gắn', async () => {
  const a = Fastify();
  await assert.rejects(U.mountFileUploads(a, { targets: [{ key: 'x', docType: 'khong-co-cham', permission: 'p' }] }), /docType/);
  await assert.rejects(U.mountFileUploads(a, { targets: [{ key: 'x', docType: 'a.b', permission: 'p', allow: ['text/html'] }] }), /allow/);
  await assert.rejects(U.mountFileUploads(a, { targets: [{ key: 'x', docType: 'a.b', permission: 'p', maxBytes: 999_999_999 }] }), /maxBytes/);
  await assert.rejects(U.mountFileUploads(a, { targets: [{ key: 'x', docType: 'a.b', permission: 'p' }, { key: 'x', docType: 'a.c', permission: 'p' }] }), /trùng/);
  await a.close();
});
