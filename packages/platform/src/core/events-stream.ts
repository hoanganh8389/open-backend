// @bizcity-layer P events
// [2026-12-28 05:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2 lát nhỏ nhất: luồng SSE chuông thông báo của người dùng (kiểm phạm vi lúc đăng ký và mỗi lần giao, con trỏ nối lại)
/**
 * LUỒNG THỜI GIAN THỰC (SSE) — chuông thông báo của người đang đăng nhập.
 *
 *   GET /api/v1/notifications/stream      text/event-stream; app tự gắn: mountNotificationStreamRoutes(app) — lõi không tự mở đường (như presence).
 *
 * Vì sao chuông trước: thông báo trong ứng dụng đã được thiết kế để người nhận đọc (câu chữ + đường dẫn, không dữ liệu nhạy cảm — notify-rules §75)
 * và đã có luật người nhận (gửi riêng một người hoặc theo quyền). Sự kiện miền thô (event_outbox.data) KHÔNG ra luồng này: muốn mở cho client phải
 * khai loại sự kiện + quyền đọc + che trường — việc của lát sau.
 *
 * Phạm vi:
 *   - lúc đăng ký: phải đăng nhập bằng người dùng (khoá API ⇒ 403); mỗi người tối đa STREAM_MAX_PER_USER luồng cùng lúc (⇒ 429);
 *   - mỗi lần giao: người dùng còn hoạt động (nghỉ ⇒ `event: end` lý do `inactive`, đóng); quyền-đích tính lại (audiencesOf) và chỉ giao thông báo
 *     gửi riêng cho người đó hoặc theo quyền người đó đang có; đúng đơn vị (RLS + điều kiện tenant_id);
 *   - luồng sống tối đa `maxMs` rồi gửi `event: end` lý do `reconnect` ⇒ client nối lại, vé được kiểm lại từ đầu (thu hồi phiên có hiệu lực trong `maxMs`).
 * Con trỏ: `id:` của mỗi tin = notifications.id (tăng dần). Nối lại bằng tiêu đề `Last-Event-ID` (EventSource tự gửi) hoặc `?after=`; không có ⇒ chỉ
 * tin mới từ lúc đăng ký. Tin đầu tiên luôn là `event: ready` (data.cursor).
 * Giao bằng thăm dò CSDL mỗi `pollMs` (một câu ngắn, không giữ kết nối CSDL giữa hai lần) ⇒ đúng với nhiều tiến trình API, không cần LISTEN / NOTIFY.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { sql } from 'kysely';
import { db } from '../db/client.js';
import { authOf, requireAuthenticated } from './auth.js';
import { Errors } from './errors.js';
import { audiencesOf } from './notify.js';
import { currentRequest, withRequestContext } from './request-context.js';

/**
 * Options of the notification SSE stream: poll interval, heartbeat interval and maximum stream lifetime (ms).
 * @bizcity-role CTR RNT
 */
export interface NotificationStreamOptions { pollMs?: number; heartbeatMs?: number; maxMs?: number }
/**
 * Concurrent notification streams allowed per user (per process).
 * @bizcity-role GRD RNT
 */
export const STREAM_MAX_PER_USER = 5;
const DEFAULTS = { pollMs: 2_000, heartbeatMs: 25_000, maxMs: 15 * 60_000 };
const CURSOR_RE = /^\d{1,18}$/;
const open = new Map<string, number>();

/**
 * Một thông báo trên luồng (khớp NotificationRow của core.notify.mine, không có cờ đã đọc).
 * @bizcity-role CTR UIX
 */
export interface StreamNotification { id: string; source: string; title: string; body: string | null; link: string | null; createdAt: string }

/**
 * Thông báo người dùng thấy được có id > `after` (tăng dần, tối đa `limit`). Cùng điều kiện người nhận với myNotifications (notify.ts).
 * @bizcity-role UIX DAT
 */
export async function notificationsAfter(tenantId: string, userId: string, permissions: readonly string[], after: string, limit = 100): Promise<StreamNotification[]> {
  const perms = permissions.length ? [...permissions] : [''];
  const r = await sql<{ id: string; source: string; title: string; body: string | null; link: string | null; created_at: Date }>`
    SELECT n.id::text, n.source, n.title, n.body, n.link, n.created_at
      FROM notifications n
     WHERE n.tenant_id = ${tenantId} AND n.id > ${after}::bigint
       AND (n.recipient_user_id = ${userId} OR n.audience_permission = ANY(${perms}::text[]))
     ORDER BY n.id LIMIT ${limit}`.execute(db);
  return r.rows.map((x) => ({ id: x.id, source: x.source, title: x.title, body: x.body, link: x.link, createdAt: new Date(x.created_at).toISOString() }));
}

const cursorOf = (req: FastifyRequest): string | null => {
  const h = req.headers['last-event-id'];
  const q = (req.query as Record<string, unknown> | undefined)?.after;
  const v = typeof h === 'string' && h ? h : typeof q === 'string' && q ? q : null;
  if (v === null) return null;
  if (!CURSOR_RE.test(v)) throw Errors.validation('Last-Event-ID / after phải là số id thông báo', { field: 'after' });
  return v;
};

/**
 * Mount `GET /api/v1/notifications/stream`: Server-Sent Events of the signed-in user's in-app notifications, scope checked at subscribe and on every delivery, resumable with `Last-Event-ID`.
 * @bizcity-role UIX RNT
 */
export async function mountNotificationStreamRoutes(app: FastifyInstance, opts: NotificationStreamOptions = {}): Promise<void> {
  const o = { ...DEFAULTS, ...opts };
  // @bizcity-route: luồng SSE (text/event-stream) — không phải thao tác nghiệp vụ, không qua phong bì ok()
  app.get('/api/v1/notifications/stream', {
    preHandler: requireAuthenticated(),
    schema: { tags: ['Hệ thống'], summary: 'Luồng SSE chuông thông báo của người đăng nhập; nối lại bằng Last-Event-ID' },
  }, async (req, reply) => {
    // ── Kiểm lúc đăng ký ──
    const a = authOf(req);
    const m = /^user:(\d{1,18})$/.exec(a.actor);
    if (a.kind !== 'user' || !m) throw Errors.forbidden('Chỉ người dùng mới có luồng thông báo');
    const userId = m[1]!;
    const tenantId = a.tenantId;
    const given = cursorOf(req);
    const key = `${currentRequest()?.siteId ?? ''}:${tenantId}:${userId}`;
    if ((open.get(key) ?? 0) >= STREAM_MAX_PER_USER) throw Errors.rateLimited(`Tối đa ${STREAM_MAX_PER_USER} luồng thông báo cùng lúc mỗi người`);
    const base = currentRequest();
    const inTenant = <T>(fn: () => Promise<T>): Promise<T> =>
      withRequestContext({ ...(base ?? { requestId: `sse-${userId}-${Date.now()}`, correlationId: `sse-${userId}` }), tenantId }, fn);
    const can = (p: never) => a.permissions.has(p);
    let cursor = given ?? await inTenant(async () => String((await sql<{ m: string }>`SELECT coalesce(max(id), 0)::text AS m FROM notifications WHERE tenant_id = ${tenantId}`.execute(db)).rows[0]?.m ?? '0'));

    open.set(key, (open.get(key) ?? 0) + 1);
    reply.hijack();
    const res = reply.raw;
    res.writeHead(200, { 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache, no-transform', connection: 'keep-alive', 'x-accel-buffering': 'no' });
    let closed = false;
    const timers: { poll?: NodeJS.Timeout; beat?: NodeJS.Timeout; life?: NodeJS.Timeout } = {};
    const write = (s: string) => { if (!closed) res.write(s); };
    const send = (event: string, data: unknown, id?: string) => write(`${id ? `id: ${id}\n` : ''}event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    const close = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timers.poll); clearTimeout(timers.beat); clearTimeout(timers.life);
      const n = (open.get(key) ?? 1) - 1;
      if (n > 0) open.set(key, n); else open.delete(key);
      res.end();
    };
    const end = (reason: string) => { send('end', { reason }); close(); };
    req.raw.on('close', close);
    write(`retry: ${o.pollMs}\n\n`);
    send('ready', { cursor });

    // ── Kiểm mỗi lần giao ──
    const tick = async (): Promise<void> => {
      if (closed) return;
      try {
        await inTenant(async () => {
          const u = await sql<{ active: boolean }>`SELECT is_active AS active FROM users WHERE id = ${userId}::bigint AND tenant_id = ${tenantId}::bigint`.execute(db);
          if (!u.rows[0]?.active) { end('inactive'); return; }
          const items = await notificationsAfter(tenantId, userId, await audiencesOf(db, tenantId, can), cursor);
          for (const it of items) { send('notification', it, it.id); cursor = it.id; }
        });
      } catch (err) {
        req.log?.warn?.({ err, evt: 'bizcity.sse.poll_failed' }, 'Luồng thông báo: lỗi đọc, sẽ thử lại');
      }
      if (!closed) timers.poll = setTimeout(() => { void tick(); }, o.pollMs);
    };
    const beat = () => { write(': ping\n\n'); if (!closed) timers.beat = setTimeout(beat, o.heartbeatMs); };
    timers.beat = setTimeout(beat, o.heartbeatMs);
    timers.life = setTimeout(() => end('reconnect'), o.maxMs);
    await tick();
  });
}

/**
 * Number of open notification streams (all users, this process) — for tests and metrics.
 * @bizcity-role TST RNT
 */
export const openNotificationStreams = (): number => [...open.values()].reduce((s, n) => s + n, 0);
