// @bizcity-layer P documents
// [2026-12-28 06:59 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB11-R2: tải tệp lên có kiểm quyền trên kho tệp sẵn có (document_attachments + đường dẫn ký của file-links.ts).
/**
 * TẢI TỆP LÊN — app tự gắn (như luồng thông báo / openapi), không sửa createServer, không kho lưu mới:
 *
 *   mountFileUploads(app, { targets, quotaBytes? })
 *     POST /api/v1/files/upload        multipart/form-data: trường `target`, `id`, `kind?`, `note?` + đúng một phần tệp `file`
 *                                      ⇒ 201 { attachment, link } (link = đường dẫn ký tải về, như core.files.link)
 *     POST /api/v1/files/link/revoke   JSON { attachmentId, linkId? } ⇒ thu hồi một đường dẫn (linkId) hoặc mọi đường dẫn của tệp ⇒ tải bằng vé cũ 410
 *   Tải về vẫn qua GET /api/v1/files/dl của mountFileLinks (app phải gắn cả hai).
 *
 * Kiểm theo thứ tự: đăng nhập (401) → đích khai báo (400) → quyền của đích (403) → mã bản ghi đúng dạng (400) → đúng một tệp, không rỗng
 * → trần cỡ (413 FILE_TOO_LARGE; mặc định = MAX_ATTACHMENT_BYTES của documents, đích được hạ thấp hơn) → kiểu đoán theo byte đầu, KHÔNG tin
 * header của trình duyệt (415 FILE_TYPE_NOT_ALLOWED; HTML / SVG / tệp lạ luôn bị từ chối) → `authorize` của đích trong đúng đơn vị (404:
 * bản ghi của đơn vị khác hay không có đều như nhau) → hạn mức đơn vị (413 FILE_QUOTA_EXCEEDED; khoá theo đơn vị để hai lần tải song song không
 * cùng lọt) → ghi tệp (documents.attach: băm, chống trùng) + nhật ký `file.upload` + cấp đường dẫn ký.
 * Hạn mức = tổng `size_bytes` tệp chưa gỡ của đơn vị; mức của đơn vị đọc ở `tenants.settings.file_links.quota_bytes`, không có thì `quotaBytes`
 * của app (mặc định 1 GiB).
 * Bộ đọc multipart tự viết (không thêm thư viện: cây phụ thuộc chưa có @fastify/multipart / busboy), chỉ trong phạm vi tuyến này,
 * đọc cả thân vào bộ nhớ với trần = cỡ tối đa của đích + 64 KB.
 */
import { AsyncLocalStorage } from 'node:async_hooks';
import { createHash } from 'node:crypto';
import type { FastifyInstance, FastifyReply } from 'fastify';
import { sql } from 'kysely';
import { DOC_REF_RE } from '@bizcity/contracts';
import { db, type Db } from '../db/client.js';
import { authOf, requireAuthenticated } from './auth.js';
import { writeAudit } from './audit.js';
import { documents, MAX_ATTACHMENT_BYTES } from './documents.js';
import { Errors } from './errors.js';
import { FILE_LINK_TTL_DEFAULT, FILE_LINK_TTL_MAX, mintFileLink, revokeFileLinks } from './file-links.js';
import { ok } from './http.js';
import { currentRequest, withRequestContext } from './request-context.js';
// [2026-12-29 08:56 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 hardening — the core checks the target record itself when the docType is a registered entity
import { getEntity, onTable, tableOf } from '../entity/entity.js';
// [2026-12-30 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — đọc danh sách tệp / đích cho console p1 (chủ duyệt #1105 Q6–Q9; OB-L0 2026-12-30): hai action ĐỌC, chỉ HTTP, chỉ gắn khi bật files
import { z } from 'zod';
import { defineAction, type AnyActionDef } from './actions.js';
import { PERMISSIONS, listModulePermissions } from './auth.js';
import { PERSONAL_ATTACHMENT_KINDS } from './file-links.js';

/**
 * Kiểu tệp nhận được — xác định bằng byte đầu (và đuôi tên cho tệp văn bản / Office), không theo header của trình duyệt.
 * @bizcity-role CTR GRD
 */
export const UPLOAD_SNIFFABLE_TYPES = [
  'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'application/pdf', 'text/plain', 'text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
] as const;
/**
 * One sniffable upload content type.
 * @bizcity-role CTR
 */
export type UploadType = typeof UPLOAD_SNIFFABLE_TYPES[number];
/**
 * Hạn mức mặc định của một đơn vị (1 GiB) khi app không truyền `quotaBytes` và đơn vị không có `file_links.quota_bytes`.
 * @bizcity-role GRD
 */
export const FILE_UPLOAD_QUOTA_DEFAULT = 1024 * 1024 * 1024;

/**
 * Đích tải lên mà app khai báo: tệp gắn vào chứng từ `<docType>:<id>`, ai có `permission` mới được tải / thu hồi.
 * `authorize` (khuyên dùng) kiểm bản ghi `id` có thật trong đơn vị của người gọi — trả false ⇒ 404.
 * docType là thực thể đã đăng ký (defineEntity / defineCollection) ⇒ lõi tự kiểm bản ghi có trong đơn vị của người gọi trước authorize (không có ⇒ 404); docType khác ⇒ chỉ authorize.
 * @bizcity-role CTR GRD
 */
export interface FileUploadTarget {
  key: string;
  docType: string;
  permission: string;
  kind?: string;
  allow?: readonly UploadType[];
  maxBytes?: number;
  idPattern?: RegExp;
  authorize?: (c: { tx: Db; tenantId: string; actor: string; id: string }) => Promise<boolean>;
}
/**
 * Options of `mountFileUploads`: declared targets, default per-tenant quota (bytes) and the TTL of the link returned after upload.
 * @bizcity-role CTR
 */
export interface FileUploadOptions { targets: readonly FileUploadTarget[]; quotaBytes?: number; linkTtlSec?: number }

const DEFAULT_ALLOW: readonly UploadType[] = UPLOAD_SNIFFABLE_TYPES;
const KEY_RE = /^[a-z][a-z0-9._-]{0,63}$/;

/**
 * Đoán kiểu tệp theo nội dung. Văn bản chỉ nhận khi là UTF-8 hợp lệ, không ký tự điều khiển lạ, không có dấu hiệu HTML / SVG / XML.
 * Tệp nén (PK) chỉ thành docx / xlsx khi tên đuôi đúng. Không nhận ra ⇒ null.
 * @bizcity-role GRD
 */
export function sniffUploadType(data: Buffer, fileName: string): UploadType | null {
  const head = (s: string) => data.subarray(0, s.length).toString('latin1') === s;
  const ext = (/\.([a-z0-9]{1,8})$/i.exec(fileName)?.[1] ?? '').toLowerCase();
  if (data.length >= 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (head('GIF87a') || head('GIF89a')) return 'image/gif';
  if (data.length >= 12 && head('RIFF') && data.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  if (head('%PDF-')) return 'application/pdf';
  if (data.length >= 4 && data[0] === 0x50 && data[1] === 0x4b && data[2] === 0x03 && data[3] === 0x04) {
    if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === 'xlsx') return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    return null;
  }
  let text: string;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(data); } catch { return null; }
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text)) return null;
  if (/<\s*(!doctype|html|svg|script|iframe|object|embed|\?xml|body|head|meta)\b/i.test(text.slice(0, 4096))) return null;
  return ext === 'csv' ? 'text/csv' : 'text/plain';
}

interface Part { name: string; fileName?: string; data: Buffer }
/**
 * Đọc thân multipart/form-data đã nằm trong bộ nhớ. Sai dạng ⇒ null. Tối đa 16 phần.
 * @bizcity-role FND
 */
export function parseMultipart(body: Buffer, contentType: string): Part[] | null {
  const m = /boundary=(?:"([^"]{1,70})"|([^\s;]{1,70}))/i.exec(contentType);
  const b = m?.[1] ?? m?.[2];
  if (!b) return null;
  const delim = Buffer.from(`--${b}`);
  const parts: Part[] = [];
  let pos = body.indexOf(delim);
  if (pos < 0) return null;
  while (parts.length <= 16) {
    pos += delim.length;
    if (body.subarray(pos, pos + 2).toString('latin1') === '--') return parts;
    if (body.subarray(pos, pos + 2).toString('latin1') !== '\r\n') return null;
    pos += 2;
    const hEnd = body.indexOf('\r\n\r\n', pos);
    if (hEnd < 0 || hEnd - pos > 4096) return null;
    const headers = body.subarray(pos, hEnd).toString('utf8');
    const next = body.indexOf(Buffer.concat([Buffer.from('\r\n'), delim]), hEnd + 4);
    if (next < 0) return null;
    const cd = /^content-disposition:\s*form-data\s*;(.*)$/im.exec(headers)?.[1] ?? '';
    const name = /(?:^|;)\s*name="([^"]*)"/i.exec(cd)?.[1];
    if (name === undefined) return null;
    const fn = /(?:^|;)\s*filename="([^"]*)"/i.exec(cd)?.[1];
    parts.push({ name, ...(fn !== undefined ? { fileName: fn } : {}), data: body.subarray(hEnd + 4, next) });
    pos = next + 2;
  }
  return null;
}

// [2026-12-29 08:56 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 hardening — core-side existence check of the upload target
/**
 * Is the target record visible to the caller? When `docType` is an entity registered with `defineEntity` / `defineCollection`, the core reads its table
 * inside the caller's tenant (tenant_id filter + RLS of the request): missing, archived or not, ⇒ false ⇒ 404 even when `authorize` returns true.
 * Any other docType (not an entity the core knows) ⇒ null: the core cannot check, the target's `authorize` stays the only check, as before.
 */
async function targetVisible(trx: Db, docType: string, tenantId: string, id: string): Promise<boolean | null> {
  const ent = getEntity(docType);
  if (!ent) return null;
  if (!/^\d{1,19}$/.test(id)) return false;
  const r = await onTable(ent, trx, (tx) => sql<{ x: number }>`SELECT 1 AS x FROM ${sql.table(tableOf(ent))} WHERE tenant_id = ${tenantId} AND id = ${id}::bigint LIMIT 1`.execute(tx as Db));
  return r.rows.length > 0;
}

const fail = (reply: FastifyReply, status: number, code: string, message: string, details: Record<string, unknown>) =>
  reply.status(status).send({ ok: false, error: { code, message, details } });

type UploadOutcome =
  | { kind: 'not_found' }
  | { kind: 'quota'; usedBytes: number; quotaBytes: number }
  | { kind: 'ok'; attachment: { id: string; fileName: string; contentType: string; sizeBytes: number; created: boolean }; link: Awaited<ReturnType<typeof mintFileLink>> };

// [2026-12-30 01:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 FILES-ONE-CONFIG — one upload configuration (OB-L3 nit on #1229): resolved and checked once, read by both the upload routes and the list actions
/**
 * A checked upload configuration: targets by key, the default tenant quota and the link TTL. Made only by `resolveFileUploads`;
 * `mountFileUploads` and `bindFileList` given the same value read the same targets and quota, so they cannot disagree.
 * @bizcity-role CTR
 */
export interface FileUploadConfig { readonly targets: ReadonlyMap<string, FileUploadTarget>; readonly quotaBytes: number; readonly linkTtlSec: number }
const resolvedConfigs = new WeakSet<object>();
/**
 * Check the declared targets (key, docType, permission, maxBytes, allow), the quota and the link TTL once and return a frozen configuration.
 * Throws on a bad declaration, at start.
 * @bizcity-role GRD RNT
 */
export function resolveFileUploads(opts: FileUploadOptions | FileUploadConfig): FileUploadConfig {
  if (resolvedConfigs.has(opts)) return opts as FileUploadConfig;
  const o = opts as FileUploadOptions;
  const targets = new Map<string, FileUploadTarget>();
  for (const t of o.targets) {
    if (!KEY_RE.test(t.key) || targets.has(t.key)) throw new Error(`Đích tải lên "${t.key}" sai dạng hoặc trùng`);
    if (!DOC_REF_RE.test(`${t.docType}:1`)) throw new Error(`Đích "${t.key}": docType "${t.docType}" phải dạng <module>.<loại>`);
    if (!t.permission) throw new Error(`Đích "${t.key}" thiếu permission`);
    if (t.maxBytes !== undefined && (!Number.isInteger(t.maxBytes) || t.maxBytes < 1 || t.maxBytes > MAX_ATTACHMENT_BYTES)) throw new Error(`Đích "${t.key}": maxBytes 1..${MAX_ATTACHMENT_BYTES}`);
    if (t.allow?.some((x) => !(UPLOAD_SNIFFABLE_TYPES as readonly string[]).includes(x))) throw new Error(`Đích "${t.key}": allow chỉ gồm ${UPLOAD_SNIFFABLE_TYPES.join(', ')}`);
    targets.set(t.key, t);
  }
  const quotaBytes = o.quotaBytes ?? FILE_UPLOAD_QUOTA_DEFAULT;
  if (!Number.isSafeInteger(quotaBytes) || quotaBytes < 1) throw new Error('quotaBytes phải là số nguyên dương');
  const linkTtlSec = o.linkTtlSec ?? FILE_LINK_TTL_DEFAULT;
  if (!Number.isInteger(linkTtlSec) || linkTtlSec < 30 || linkTtlSec > FILE_LINK_TTL_MAX) throw new Error(`linkTtlSec 30..${FILE_LINK_TTL_MAX}`);
  const cfg = Object.freeze({ targets, quotaBytes, linkTtlSec });
  resolvedConfigs.add(cfg);
  return cfg;
}

/**
 * Gắn tuyến tải tệp lên + thu hồi đường dẫn ký (xem đầu tệp). Kiểm khai báo đích lúc gắn: khoá trùng, docType sai dạng, thiếu quyền,
 * kiểu ngoài danh sách đoán được, trần cỡ vượt MAX_ATTACHMENT_BYTES ⇒ ném lỗi ngay khi khởi động.
 * @bizcity-role DAT RNT GRD
 */
export async function mountFileUploads(app: FastifyInstance, opts: FileUploadOptions | FileUploadConfig): Promise<void> {
  // [2026-12-30 01:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 FILES-ONE-CONFIG — the same checked configuration as bindFileList when given one
  const cfg = resolveFileUploads(opts);
  const targets = cfg.targets;
  const defaultQuota = cfg.quotaBytes;
  const ttl = cfg.linkTtlSec;
  const bodyLimit = Math.max(...[...targets.values()].map((t) => t.maxBytes ?? MAX_ATTACHMENT_BYTES), 1) + 64 * 1024;

  const inTenant = <T>(tenantId: string, tag: string, fn: () => Promise<T>): Promise<T> => {
    const base = currentRequest();
    return withRequestContext({ ...(base ?? { requestId: `${tag}-${Date.now()}`, correlationId: tag }), tenantId }, fn);
  };

  await app.register(async (scope) => {
    // Bộ đọc thân multipart chỉ trong phạm vi tuyến này (đóng gói Fastify) — không đụng bộ đọc của cả máy chủ.
    scope.addContentTypeParser('multipart/form-data', { parseAs: 'buffer', bodyLimit }, (_req, body, done) => done(null, body));

    // @bizcity-route: tải tệp lên multipart — không qua defineAction vì thân là nhị phân; quyền theo đích khai báo
    scope.post('/api/v1/files/upload', {
      preHandler: requireAuthenticated(),
      schema: { tags: ['Hệ thống'], summary: 'Tải tệp lên một đích khai báo (multipart); trả đường dẫn ký tải về' },
    }, async (req, reply) => {
      const a = authOf(req);
      const ct = String(req.headers['content-type'] ?? '');
      const parts = Buffer.isBuffer(req.body) && /^multipart\/form-data/i.test(ct) ? parseMultipart(req.body, ct) : null;
      if (!parts) throw Errors.validation('Thân yêu cầu phải là multipart/form-data hợp lệ');
      const field = (n: string) => { const p = parts.find((x) => x.name === n && x.fileName === undefined); return p ? p.data.toString('utf8').trim() : undefined; };
      const files = parts.filter((x) => x.fileName !== undefined);
      const target = targets.get(field('target') ?? '');
      if (!target) throw Errors.validation('Đích tải lên không có trong danh sách app khai báo', { reason: 'FILE_TARGET_UNKNOWN' });
      if (!a.permissions.has(target.permission as never)) throw Errors.forbidden(`Cần quyền ${target.permission} để tải tệp lên đích này`);
      const id = field('id') ?? '';
      if (!(target.idPattern ?? /^\d{1,19}$/).test(id) || !DOC_REF_RE.test(`${target.docType}:${id}`)) throw Errors.validation('Mã bản ghi không đúng dạng');
      if (files.length !== 1 || files[0]!.name !== 'file') throw Errors.validation('Cần đúng một tệp ở trường "file"');
      const file = files[0]!;
      const fileName = (file.fileName ?? '').trim();
      if (!fileName || fileName.length > 200) throw Errors.validation('Tên tệp 1–200 ký tự');
      if (!file.data.length) throw Errors.validation('Tệp rỗng');
      const max = target.maxBytes ?? MAX_ATTACHMENT_BYTES;
      if (file.data.length > max) return fail(reply, 413, 'FILE_TOO_LARGE', `Tệp vượt ${max} byte của đích ${target.key}`, { reason: 'FILE_TOO_LARGE', maxBytes: max, fileBytes: file.data.length });
      const type = sniffUploadType(file.data, fileName);
      const allow = target.allow ?? DEFAULT_ALLOW;
      if (!type || !allow.includes(type)) {
        return fail(reply, 415, 'FILE_TYPE_NOT_ALLOWED', 'Kiểu tệp không được nhận (xét theo nội dung tệp, không theo header)', { reason: 'FILE_TYPE_NOT_ALLOWED', detected: type, allowed: allow });
      }
      const kind = field('kind') || target.kind || 'upload';
      const note = field('note') ?? '';
      if (note.length > 500) throw Errors.validation('Ghi chú tối đa 500 ký tự');
      const tenantId = a.tenantId;
      const docRef = `${target.docType}:${id}`;
      const sha256 = createHash('sha256').update(file.data).digest('hex');

      const out = await inTenant(tenantId, 'upload', () => db.transaction().execute(async (trx): Promise<UploadOutcome> => {
        // [2026-12-29 08:56 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 hardening — a registered entity's record must exist in the caller's tenant (RLS + tenant_id), whatever authorize says
        if ((await targetVisible(trx, target.docType, tenantId, id)) === false) return { kind: 'not_found' };
        if (target.authorize && !(await target.authorize({ tx: trx, tenantId, actor: a.actor, id }))) return { kind: 'not_found' };
        // Khoá theo đơn vị: hai lần tải song song không cùng đọc "còn chỗ" rồi cùng ghi
        await sql`SELECT pg_advisory_xact_lock(hashtext(${`bizcity.files.quota:${tenantId}`}))`.execute(trx);
        const same = await trx.selectFrom('document_attachments').select('id').where('tenant_id', '=', tenantId).where('doc_ref', '=', docRef)
          .where('sha256', '=', sha256).where('archived_at', 'is', null).executeTakeFirst();
        if (!same) {
          const q = (await sql<{ used: string; quota: unknown }>`SELECT
              (SELECT coalesce(sum(size_bytes), 0)::text FROM document_attachments WHERE tenant_id = ${tenantId} AND archived_at IS NULL) AS used,
              (SELECT settings #> '{file_links,quota_bytes}' FROM tenants WHERE id = ${tenantId}) AS quota`.execute(trx)).rows[0]!;
          const own = Number(q.quota);
          const quotaBytes = Number.isSafeInteger(own) && own > 0 ? own : defaultQuota;
          const usedBytes = Number(q.used);
          if (usedBytes + file.data.length > quotaBytes) return { kind: 'quota', usedBytes, quotaBytes };
        }
        const att = await documents.attach(trx, tenantId, docRef, { fileName, contentType: type, data: file.data }, { kind, note }, a.actor);
        await writeAudit(trx, { tenantId, actor: a.actor, action: 'file.upload', objectType: 'attachment', objectId: att.id, after: { target: target.key, docRef, bytes: att.sizeBytes, contentType: type, created: att.created } });
        const link = await mintFileLink(trx, { tenantId, actor: a.actor, attachment: { id: att.id, file_name: att.fileName, content_type: att.contentType }, ttlSec: ttl });
        return { kind: 'ok', attachment: { id: att.id, fileName: att.fileName, contentType: att.contentType, sizeBytes: att.sizeBytes, created: att.created }, link };
      }));
      if (out.kind === 'not_found') throw Errors.notFound('bản ghi để gắn tệp');
      if (out.kind === 'quota') {
        return fail(reply, 413, 'FILE_QUOTA_EXCEEDED', 'Đơn vị đã dùng hết hạn mức lưu tệp — gỡ bớt tệp hoặc xin nâng hạn mức', { reason: 'FILE_QUOTA_EXCEEDED', usedBytes: out.usedBytes, quotaBytes: out.quotaBytes, fileBytes: file.data.length });
      }
      return reply.status(201).send(ok({ attachment: out.attachment, link: out.link }));
    });
  });

  // @bizcity-route: thu hồi đường dẫn ký của tệp thuộc một đích khai báo
  app.post<{ Body: { attachmentId?: unknown; linkId?: unknown } }>('/api/v1/files/link/revoke', {
    preHandler: requireAuthenticated(),
    schema: { tags: ['Hệ thống'], summary: 'Thu hồi một đường dẫn ký (linkId) hoặc mọi đường dẫn ký của một tệp' },
  }, async (req, reply) => {
    const a = authOf(req);
    const b = (req.body ?? {}) as { attachmentId?: unknown; linkId?: unknown };
    const attachmentId = typeof b.attachmentId === 'string' && /^\d{1,19}$/.test(b.attachmentId) ? b.attachmentId : null;
    if (!attachmentId) throw Errors.validation('attachmentId là chuỗi số');
    if (b.linkId !== undefined && typeof b.linkId !== 'string') throw Errors.validation('linkId là chuỗi');
    const linkId = b.linkId as string | undefined;
    const out = await inTenant(a.tenantId, 'revoke', () => db.transaction().execute(async (trx) => {
      const r = await trx.selectFrom('document_attachments').select(['id', 'doc_ref']).where('tenant_id', '=', a.tenantId)
        .where('id', '=', attachmentId as never).where('archived_at', 'is', null).executeTakeFirst();
      // Tệp không thuộc đích nào app khai báo ⇒ như không có (tuyến này chỉ quản tệp tải qua đích)
      const target = r ? [...targets.values()].find((t) => String(r.doc_ref).startsWith(`${t.docType}:`)) : undefined;
      if (!r || !target) return 'not_found' as const;
      if (!a.permissions.has(target.permission as never)) return 'forbidden' as const;
      return revokeFileLinks(trx, { tenantId: a.tenantId, actor: a.actor, attachmentId, linkId });
    }));
    if (out === 'not_found') throw Errors.notFound('tệp đính kèm');
    if (out === 'forbidden') throw Errors.forbidden('Không có quyền thu hồi đường dẫn của tệp này');
    return reply.send(ok(out));
  });
}

// [2026-12-30 12:42 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — hai action đọc cho console p1 Tệp. Quyền: documents:read + đích "dùng được" với người gọi (có quyền của đích, hoặc một quyền
//   cùng nhóm, vd documents:read với đích documents:write) — đích hoàn toàn ngoài quyền thì không hiện. Danh sách tệp còn qua kiểm có bản ghi của lõi
//   (#1195, targetVisible) và authorize của đích, đúng như tải lên: bản ghi của đơn vị khác / không có ⇒ 404.
// [2026-12-30 01:03 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 review OB-L3 — (1) không còn biến cấp module: đích + hạn mức mặc định gắn theo TỪNG server. Một hook onRequest của server mở một
//   AsyncLocalStorage với bảng đích của chính nó (cùng cách registerRequestContext mở RequestContext), nên hai createServer({ files }) trong một tiến trình
//   không đọc lẫn đích, authorize hay hạn mức của nhau. Mã action vẫn là một (registry action toàn tiến trình từ chối hai định nghĩa cùng mã).
interface FileListScope { targets: ReadonlyMap<string, FileUploadTarget>; quotaBytes: number }
const fileScope = new AsyncLocalStorage<FileListScope>();
const scopeOf = (): FileListScope => fileScope.getStore() ?? { targets: new Map(), quotaBytes: FILE_UPLOAD_QUOTA_DEFAULT };

/**
 * Bind this server's upload targets and default quota to `core.files.targets` / `core.files.list`: an `onRequest` hook opens the scope for every
 * request of `app`, so each server sees only its own targets. Call it before the actions are mounted (createServer does, when `files` is on);
 * an app that mounts `mountFileUploads` itself calls it with the same targets, then mounts `FILE_LIST_ACTIONS`.
 * @bizcity-role RNT GRD
 */
export function bindFileList(app: FastifyInstance, opts: FileUploadOptions | FileUploadConfig): void {
  // [2026-12-30 01:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 FILES-ONE-CONFIG — same checked configuration as mountFileUploads (targets + quota are the very objects the upload route uses)
  const cfg = resolveFileUploads(opts);
  const scope: FileListScope = { targets: cfg.targets, quotaBytes: cfg.quotaBytes };
  app.addHook('onRequest', (_req, _reply, done) => { fileScope.run(scope, done); });
}
const MAX_LISTED_FILES = 200;

/** Permission group of a key: the part before the last `:` (`documents:write` ⇒ `documents`). */
const permissionGroup = (p: string): string => (p.includes(':') ? p.slice(0, p.lastIndexOf(':')) : p);
/**
 * Does an upload target apply to the caller? Yes when the caller holds the target's permission, or any known permission of the same group
 * (a viewer with `documents:read` sees a `documents:write` target, read-only). A target wholly outside the caller's rights does not apply.
 * @bizcity-role GRD
 */
export function fileTargetApplies(target: Pick<FileUploadTarget, 'permission'>, can: (p: string) => boolean): boolean {
  if (can(target.permission)) return true;
  const g = permissionGroup(target.permission);
  return [...PERMISSIONS, ...listModulePermissions().map((x) => x.key)].some((p) => permissionGroup(p) === g && can(p));
}

async function quotaOf(tx: Db, tenantId: string): Promise<{ usedBytes: number; quotaBytes: number }> {
  const q = (await sql<{ used: string; quota: unknown }>`SELECT
      (SELECT coalesce(sum(size_bytes), 0)::text FROM document_attachments WHERE tenant_id = ${tenantId} AND archived_at IS NULL) AS used,
      (SELECT settings #> '{file_links,quota_bytes}' FROM tenants WHERE id = ${tenantId}) AS quota`.execute(tx)).rows[0]!;
  const own = Number(q.quota);
  return { usedBytes: Number(q.used), quotaBytes: Number.isSafeInteger(own) && own > 0 ? own : scopeOf().quotaBytes };
}

const targetOut = z.object({ key: z.string(), docType: z.string(), permission: z.string(), canUpload: z.boolean(), maxBytes: z.number(), allow: z.array(z.string()) });
/**
 * Action `core.files.targets` (GET /api/v1/files/targets): the upload targets the app declared that apply to the caller (`canUpload` = holds the target's
 * permission), plus the tenant's used bytes and quota. Mounted only with `createServer({ files })`.
 * @bizcity-role DAT GRD
 */
export const filesTargetsAction = defineAction({
  id: 'core.files.targets', title: 'Tệp: các đích tải lên dùng được', permission: 'documents:read', effect: 'read', idempotency: 'natural',
  input: z.object({}),
  output: z.object({ targets: z.array(targetOut), usedBytes: z.number(), quotaBytes: z.number() }),
  expose: { http: { method: 'GET', path: '/api/v1/files/targets' }, mcp: false, ai: 'deny' },
  async handler(ctx) {
    const can = (p: string) => ctx.can(p as never);
    const targets = [...scopeOf().targets.values()].filter((t) => fileTargetApplies(t, can)).map((t) => ({
      key: t.key, docType: t.docType, permission: t.permission, canUpload: can(t.permission), maxBytes: t.maxBytes ?? MAX_ATTACHMENT_BYTES, allow: [...(t.allow ?? DEFAULT_ALLOW)],
    }));
    return { targets, ...(await quotaOf(ctx.data.tx as Db, ctx.tenant.id)) };
  },
});

const fileOut = z.object({ id: z.string(), fileName: z.string(), contentType: z.string(), sizeBytes: z.number(), kind: z.string(), createdAt: z.string() });
/**
 * Action `core.files.list` (GET /api/v1/files?target=&id=): the files attached to one record through a declared target, newest first (at most 200),
 * plus the tenant's used bytes and quota. Same checks as an upload: declared target, a target that applies to the caller, id format, the record exists
 * in the caller's tenant (core check for registered entities, then the target's `authorize`) ⇒ else 404. Other people's personal files are never listed.
 * @bizcity-role DAT GRD
 */
export const filesListAction = defineAction({
  id: 'core.files.list', title: 'Tệp: danh sách tệp của một bản ghi', permission: 'documents:read', effect: 'read', idempotency: 'natural',
  input: z.object({ target: z.string().min(1).max(64), id: z.string().min(1).max(64) }),
  output: z.object({ target: z.string(), docRef: z.string(), items: z.array(fileOut), truncated: z.boolean(), usedBytes: z.number(), quotaBytes: z.number() }),
  expose: { http: { method: 'GET', path: '/api/v1/files' }, mcp: false, ai: 'deny' },
  async handler(ctx, { target: key, id }) {
    const target = scopeOf().targets.get(key);
    if (!target) throw Errors.validation('Đích tải lên không có trong danh sách app khai báo', { reason: 'FILE_TARGET_UNKNOWN' });
    if (!fileTargetApplies(target, (p) => ctx.can(p as never))) throw Errors.forbidden(`Đích ${key} nằm ngoài quyền của tài khoản`);
    if (!(target.idPattern ?? /^\d{1,19}$/).test(id) || !DOC_REF_RE.test(`${target.docType}:${id}`)) throw Errors.validation('Mã bản ghi không đúng dạng');
    const tx = ctx.data.tx as Db;
    const tenantId = ctx.tenant.id;
    if ((await targetVisible(tx, target.docType, tenantId, id)) === false) throw Errors.notFound('bản ghi');
    if (target.authorize && !(await target.authorize({ tx, tenantId, actor: ctx.actor.id, id }))) throw Errors.notFound('bản ghi');
    const docRef = `${target.docType}:${id}`;
    const rows = await tx.selectFrom('document_attachments').select(['id', 'file_name', 'content_type', 'size_bytes', 'kind', 'created_at'])
      .where('tenant_id', '=', tenantId).where('doc_ref', '=', docRef).where('archived_at', 'is', null)
      .where('kind', 'not in', [...PERSONAL_ATTACHMENT_KINDS]).orderBy('created_at', 'desc').orderBy('id', 'desc').limit(MAX_LISTED_FILES + 1).execute();
    const items = rows.slice(0, MAX_LISTED_FILES).map((r) => ({ id: String(r.id), fileName: String(r.file_name), contentType: String(r.content_type), sizeBytes: Number(r.size_bytes), kind: String(r.kind), createdAt: new Date(r.created_at as never).toISOString() }));
    return { target: key, docRef, items, truncated: rows.length > MAX_LISTED_FILES, ...(await quotaOf(tx, tenantId)) };
  },
});
/**
 * The two read actions of the file store (`core.files.targets`, `core.files.list`). `createServer({ files })` mounts them with the other file actions;
 * an app that calls `mountFileUploads` itself calls `bindFileList(app, { targets })` first, then mounts them with `mountActions`.
 * @bizcity-role DAT RNT
 */
export const FILE_LIST_ACTIONS: readonly AnyActionDef[] = [filesTargetsAction, filesListAction] as AnyActionDef[];
