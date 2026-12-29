// @bizcity-layer P events
// [2026-12-29 03:47 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10 luồng SSE sự kiện miền (OB-L0 duyệt 2026-12-29, phương án (a)–(e)). THỬ NGHIỆM: hình dạng còn đổi được.
/**
 * LUỒNG SỰ KIỆN MIỀN (SSE) — EXPERIMENTAL. Hình dạng API còn có thể đổi trong các bản 0.9.x.
 *
 *   defineStreamEvent({ type, permission, fields })   module khai một loại sự kiện được ra luồng: quyền đọc + DANH SÁCH TRẮNG khoá data cấp một.
 *   mountDomainEventStreamRoutes(app, opts?)          GET /api/v1/events/stream?types=a.b.c,d.e.f — app tự gắn (lõi không tự mở đường).
 *
 * Luật:
 *   - Loại chưa khai KHÔNG BAO GIỜ ra luồng. Lõi không khai loại nào; app / module tự quyết.
 *   - Chỉ khoá data có trong `fields` được gửi (danh sách trắng, không bao giờ danh sách đen); giá trị của khoá được gửi nguyên. Không gửi subject,
 *     actor, correlation, trace. Muốn lộ thêm thì khai thêm khoá.
 *   - Quyền theo loại + RLS đơn vị; KHÔNG lọc theo từng bản ghi (chi nhánh / người phụ trách) ⇒ sự kiện cần lọc theo bản ghi thì KHÔNG được khai.
 *   - Chỉ phiên người dùng (Bearer); khoá API ⇒ 403 (máy đã có webhook app + outbox).
 *   - Dùng chung bộ phục vụ serveSse của chuông (events-stream.ts): quyền tính lại MỖI LẦN GIAO từ vé phiên (vai bị thu hồi ⇒ ngừng giao loại đó;
 *     phiên thu hồi / vé hết hạn ⇒ end), chờ giao dịch cũ còn mở (không hổng khi ghi lệch thứ tự), con trỏ = event_outbox.seq, nối lại bằng
 *     Last-Event-ID; con trỏ lạ / cũ hơn cửa sổ ⇒ `event: reset`.
 *   - `?types=` chọn loại; không có ⇒ mọi loại đã khai. Loại xin mà chưa khai ⇒ 400. Lúc đăng ký không có quyền với loại nào đã chọn ⇒ 403.
 *
 * Tin trên luồng: `id: <seq>`, `event: event`, data = { eventId, type, version, occurredAt, data: { ...khoá trong danh sách trắng } }.
 */
import type { FastifyInstance } from 'fastify';
import { sql } from 'kysely';
import { db } from '../db/client.js';
import { authOf, requireAuthenticated, type Permission } from './auth.js';
import { Errors } from './errors.js';
import { serveSse, type NotificationStreamOptions, type SseFeed } from './events-stream.js';

/**
 * A domain event type that may go out on the event stream: the permission needed to read it and the allowlist of top-level `data` keys sent.
 * EXPERIMENTAL — the shape may change.
 * @bizcity-role CTR EVT
 */
export interface StreamEventDef { type: string; permission: string; fields: readonly string[] }

const TYPE_RE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+){2,}$/;
const PERM_RE = /^[a-z][a-z0-9_.-]*:[a-z][a-z0-9_.-]*$/;
const FIELD_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;
const declared = new Map<string, StreamEventDef>();

/**
 * Declare a domain event type as streamable. Undeclared types never stream. `fields` is an allowlist of top-level `data` keys (non-empty, no duplicates).
 * Declaring the same type twice with a different definition throws. EXPERIMENTAL.
 * @bizcity-role EVT GRD
 */
export function defineStreamEvent(def: StreamEventDef): StreamEventDef {
  if (!TYPE_RE.test(def.type)) throw new Error(`Luồng sự kiện: loại "${def.type}" sai khuôn <module>.<thực thể>.<việc>`);
  if (!PERM_RE.test(def.permission)) throw new Error(`Luồng sự kiện ${def.type}: quyền "${def.permission}" sai khuôn <nhóm>:<việc>`);
  if (!Array.isArray(def.fields) || def.fields.length === 0) throw new Error(`Luồng sự kiện ${def.type}: fields phải là danh sách trắng không rỗng`);
  for (const f of def.fields) if (typeof f !== 'string' || !FIELD_RE.test(f)) throw new Error(`Luồng sự kiện ${def.type}: khoá "${String(f)}" sai khuôn`);
  if (new Set(def.fields).size !== def.fields.length) throw new Error(`Luồng sự kiện ${def.type}: fields bị trùng`);
  const frozen: StreamEventDef = Object.freeze({ type: def.type, permission: def.permission, fields: Object.freeze([...def.fields]) });
  const prev = declared.get(def.type);
  if (prev && JSON.stringify(prev) !== JSON.stringify(frozen)) throw new Error(`Luồng sự kiện ${def.type}: đã khai với định nghĩa khác`);
  declared.set(def.type, frozen);
  return frozen;
}

/**
 * Declared streamable event types, sorted by type. EXPERIMENTAL.
 * @bizcity-role EVT
 */
export const listStreamEvents = (): StreamEventDef[] => [...declared.values()].sort((a, b) => a.type.localeCompare(b.type));

/** Only the allowlisted top-level keys of `data` (own properties). */
export function pickFields(data: unknown, fields: readonly string[]): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!data || typeof data !== 'object' || Array.isArray(data)) return out;
  for (const f of fields) if (Object.prototype.hasOwnProperty.call(data, f)) out[f] = (data as Record<string, unknown>)[f];
  return out;
}

type DomainItem = { id: string; settled: boolean; eventId: string; type: string; version: number; occurredAt: string; data: Record<string, unknown> };

function feedFor(types: readonly string[]): SseFeed<DomainItem> {
  return {
    name: 'domain-events', noun: 'sự kiện', event: 'event',
    head: async (tenantId) => String((await sql<{ m: string }>`SELECT coalesce(max(seq), 0)::text AS m FROM event_outbox WHERE tenant_id = ${tenantId}`.execute(db)).rows[0]?.m ?? '0'),
    cursorAge: async (tenantId, cursor, replayMs) => (await sql<{ old: boolean }>`SELECT occurred_at < now() - make_interval(secs => ${replayMs / 1000}) AS old
        FROM event_outbox WHERE tenant_id = ${tenantId} AND seq = ${cursor}::bigint`.execute(db)).rows[0] ?? null,
    async fetchAfter({ tenantId, permissions }, cursor) {
      // Quyền của LẦN GIAO NÀY: chỉ loại đã khai + đã chọn + người đang có quyền đọc.
      const allowed = types.filter((t) => { const d = declared.get(t); return !!d && permissions.has(d.permission as Permission); });
      if (!allowed.length) return [];
      // Cùng cách "settled" của chuông (notificationsAfter): không còn giao dịch nào trong CSDL này cũ hơn giao dịch đã ghi dòng.
      const r = await sql<{ seq: string; id: string; type: string; version: number; occurred_at: Date; data: unknown; settled: boolean }>`
        SELECT o.seq::text AS seq, o.id::text AS id, o.type, o.version, o.occurred_at, o.data,
               NOT EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.datname = current_database() AND a.pid <> pg_backend_pid()
                              AND a.backend_xid IS NOT NULL AND age(a.backend_xid) >= age(o.xmin)) AS settled
          FROM event_outbox o
         WHERE o.tenant_id = ${tenantId} AND o.seq > ${cursor}::bigint AND o.type = ANY(${[...allowed]}::text[])
         ORDER BY o.seq LIMIT 100`.execute(db);
      return r.rows.map((x) => ({
        id: x.seq, settled: x.settled, eventId: x.id, type: x.type, version: x.version, occurredAt: new Date(x.occurred_at).toISOString(),
        data: pickFields(x.data, declared.get(x.type)?.fields ?? []),
      }));
    },
    payload: ({ eventId, type, version, occurredAt, data }) => ({ eventId, type, version, occurredAt, data }),
  };
}

/**
 * Mount `GET /api/v1/events/stream?types=`: Server-Sent Events of declared domain events the signed-in user may read, with allowlisted fields only.
 * Session only; permission re-checked on every delivery; resumable with `Last-Event-ID` (= outbox seq). EXPERIMENTAL — the shape may change.
 * @bizcity-role EVT RNT
 */
export async function mountDomainEventStreamRoutes(app: FastifyInstance, opts: NotificationStreamOptions = {}): Promise<void> {
  // @bizcity-route: luồng SSE (text/event-stream) — không phải thao tác nghiệp vụ, không qua phong bì ok()
  app.get('/api/v1/events/stream', {
    preHandler: requireAuthenticated(),
    schema: { tags: ['Hệ thống'], summary: 'THỬ NGHIỆM — luồng SSE sự kiện miền đã khai (danh sách trắng trường); nối lại bằng Last-Event-ID' },
  }, async (req, reply) => {
    const q = (req.query as Record<string, unknown> | undefined)?.types;
    const asked = typeof q === 'string' && q.trim() ? [...new Set(q.split(',').map((t) => t.trim()).filter(Boolean))] : [...declared.keys()];
    const unknown = asked.filter((t) => !declared.has(t));
    if (unknown.length) throw Errors.validation(`Loại sự kiện chưa khai cho luồng: ${unknown.join(', ')}`, { field: 'types' });
    if (!asked.length) throw Errors.validation('Chưa có loại sự kiện nào được khai cho luồng', { field: 'types' });
    const perms = authOf(req).permissions;
    if (!asked.some((t) => perms.has(declared.get(t)!.permission as Permission))) throw Errors.forbidden('Không có quyền đọc loại sự kiện nào đã chọn');
    return serveSse(req, reply, opts, feedFor(asked));
  });
}
