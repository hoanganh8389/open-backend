// @bizcity-layer P events
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-08 07:09 PM Johnny Chu - Chu Hoàng Anh] S046-12 — lượt A app mỏng: bề mặt vận hành sự kiện miền rút từ open-ketoan (modules/system/events.routes.ts), cùng mã action, cùng đường
//   core.events.status  GET  /api/v1/system/events          (reports:read) subscriber đang đăng ký + tình trạng giao theo nơi nhận
//   core.events.replay  POST /api/v1/system/events/replay   (settings:write, bằng chứng, ai: deny, mcp: false) phát lại cho một nơi nhận (R-OUTBOX-7)
// Dead letter: tự chẩn đoán EVENT_DEAD. App gắn: mountActions(app, [...EVENTS_ACTIONS]) — lõi không tự mở đường.
import { z } from 'zod';
import { sql } from 'kysely';
import type { Db } from '../db/client.js';
import { defineAction, type AnyActionDef } from './actions.js';
import { Errors } from './errors.js';
import { eventStatus, listSubscribers, replayEvents } from './events.js';

/**
 * Action `core.events.status`: list the domain-event subscribers registered in this process and the tenant's pending / done / dead delivery counts per consumer.
 * @bizcity-role EVT TRS
 */
export const eventsStatusAction = defineAction({
  id: 'core.events.status', title: 'Tình trạng giao sự kiện miền', tags: ['Hệ thống'],
  description: 'Subscriber đang đăng ký trong tiến trình này và số việc giao chờ / xong / hết lượt (dead) theo nơi nhận của đơn vị.',
  permission: 'reports:read', effect: 'read', idempotency: 'none',
  input: z.object({}),
  output: z.object({
    subscribers: z.array(z.object({ id: z.string(), module: z.string(), on: z.array(z.string()) })),
    consumers: z.array(z.object({ consumer: z.string(), pending: z.number(), done: z.number(), dead: z.number(), oldestPendingAt: z.string().nullable() })),
  }),
  expose: { http: { method: 'GET', path: '/api/v1/system/events' }, mcp: false, ai: 'deny' },
  handler: async (ctx) => ({
    subscribers: listSubscribers().map((s) => ({ id: s.id, module: s.module, on: [...s.on] })),
    consumers: await eventStatus(ctx.data.tx, ctx.tenant.id),
  }),
});

/**
 * Action `core.events.replay`: clear processed marks and reset deliveries for one `consumer` over a `from`…`to` window (optional type / subject filter); returns the replayed count.
 * @bizcity-role EVT TRS
 */
export const eventsReplayAction = defineAction({
  id: 'core.events.replay', title: 'Phát lại sự kiện cho một nơi nhận', tags: ['Hệ thống'],
  description: 'Xoá dấu đã xử lý và đặt lại việc giao của `consumer` cho sự kiện trong khoảng `from`…`to` (lọc thêm theo loại / chủ thể). Nơi nhận phải chịu được giao lại (STD-EVT-2). Bằng chứng ghi ai phát lại.',
  permission: 'settings:write', effect: 'write', idempotency: 'required', sideEffects: ['external'],
  input: z.object({
    consumer: z.string().min(3),
    from: z.string().datetime({ offset: true }).describe('Từ thời điểm (ISO 8601)'),
    to: z.string().datetime({ offset: true }).optional(),
    type: z.string().optional(),
    subject: z.string().optional(),
  }),
  output: z.object({ replayed: z.number() }),
  expose: { http: { method: 'POST', path: '/api/v1/system/events/replay' }, mcp: false, ai: 'deny' },
  evidence: { objectType: 'event_consumer', objectId: (input) => input.consumer },
  handler: async (ctx, input) => {
    if (!listSubscribers().some((s) => s.id === input.consumer)) throw Errors.notFound(`nơi nhận sự kiện ${input.consumer}`);
    return { replayed: await replayEvents(ctx.data.tx, { tenantId: ctx.tenant.id, ...input }) };
  },
});

// [2026-12-30 05:54 PM Johnny Chu - Chu Hoàng Anh] OB-L3 G5 (owner 2026-12-30) — core.events.dead: the tenant's dead deliveries, metadata only (no payload), 50 per page, keyset cursor.
const DEAD_PAGE = 50;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** Opaque page cursor: base64url of a JSON array of strings. Anything else ⇒ VALIDATION_ERROR (never a silent first page). */
export const encodeEventCursor = (parts: string[]): string => Buffer.from(JSON.stringify(parts)).toString('base64url');
function decodeEventCursor(c: string, check: (p: string[]) => boolean): string[] {
  let p: unknown;
  try { p = JSON.parse(Buffer.from(c, 'base64url').toString('utf8')); } catch { p = null; }
  if (!Array.isArray(p) || !p.every((x) => typeof x === 'string') || !check(p as string[])) throw Errors.validation('cursor không hợp lệ — dùng nextCursor của trang trước', { reason: 'EVENT_CURSOR_INVALID' });
  return p as string[];
}
const iso = (d: Date | string | null): string | null => (d ? new Date(d).toISOString() : null);

/**
 * Action `core.events.dead` (`GET /api/v1/system/events/dead?consumer=&cursor=`): the tenant's deliveries that ran out of attempts, newest event first,
 * 50 per page. Each row: event id, receiver, type, subject, attempts, last error (≤ 500 chars) and when it died (`deadAt`; null for rows that died
 * before the core recorded it). Never the event payload. Read-only, `reports:read`, not for MCP / the assistant.
 * @bizcity-role EVT TRS
 */
export const eventsDeadAction = defineAction({
  id: 'core.events.dead', title: 'Sự kiện giao hết lượt (dead)', tags: ['Hệ thống'],
  description: 'Việc giao sự kiện của đơn vị đã hết lượt thử: mã sự kiện, nơi nhận, loại, chủ thể, số lần thử, lỗi cuối (≤ 500 ký tự), lúc hết lượt. Không có dữ liệu của sự kiện. 50 dòng mỗi trang.',
  permission: 'reports:read', effect: 'read', idempotency: 'none',
  input: z.object({ consumer: z.string().min(3).max(200).optional(), cursor: z.string().max(600).optional() }),
  output: z.object({
    items: z.array(z.object({ eventId: z.string(), consumer: z.string(), type: z.string(), subject: z.string(), attempts: z.number(), lastError: z.string().nullable(), deadAt: z.string().nullable() })),
    nextCursor: z.string().nullable(),
  }),
  expose: { http: { method: 'GET', path: '/api/v1/system/events/dead' }, mcp: false, ai: 'deny' },
  handler: async (ctx, input) => {
    const after = input.cursor ? decodeEventCursor(input.cursor, (p) => p.length === 2 && UUID_RE.test(p[0]!) && p[1]!.length > 0 && p[1]!.length <= 200) : null;
    const rows = (await sql<{ event_id: string; consumer: string; type: string; subject: string; attempts: number; last_error: string | null; done_at: Date | null }>`
      SELECT d.event_id::text, d.consumer, o.type, o.subject, d.attempts, d.last_error, d.done_at
        FROM event_deliveries d JOIN event_outbox o ON o.id = d.event_id AND o.tenant_id = d.tenant_id
       WHERE d.tenant_id = ${ctx.tenant.id} AND d.status = 'dead'
         ${input.consumer ? sql`AND d.consumer = ${input.consumer}` : sql``}
         ${after ? sql`AND (d.event_id, d.consumer) < (${after[0]}::uuid, ${after[1]})` : sql``}
       ORDER BY d.event_id DESC, d.consumer DESC
       LIMIT ${DEAD_PAGE + 1}`.execute(ctx.data.tx as Db)).rows;
    const page = rows.slice(0, DEAD_PAGE);
    const last = page[page.length - 1];
    return {
      items: page.map((r) => ({ eventId: r.event_id, consumer: r.consumer, type: r.type, subject: r.subject, attempts: Number(r.attempts), lastError: r.last_error ? r.last_error.slice(0, 500) : null, deadAt: iso(r.done_at) })),
      nextCursor: rows.length > DEAD_PAGE && last ? encodeEventCursor([last.event_id, last.consumer]) : null,
    };
  },
});

/**
 * Read-only event inspection actions (`core.events.dead`), kept apart from `EVENTS_ACTIONS` so an app that mounts the two operation actions
 * gets exactly the contract it had; mount these on purpose: `mountActions(app, [...EVENTS_READ_ACTIONS])`.
 * @bizcity-role EVT RNT
 */
export const EVENTS_READ_ACTIONS: readonly AnyActionDef[] = [eventsDeadAction] as AnyActionDef[];

/**
 * Hai action vận hành sự kiện miền.
 * @bizcity-role EVT RNT
 */
export const EVENTS_ACTIONS: readonly AnyActionDef[] = [eventsStatusAction, eventsReplayAction] as AnyActionDef[];
