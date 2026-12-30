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
 *
 * [2026-12-28 07:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2 "có": ba bảo đảm, mỗi cái có test đỏ-trước.
 *   1. QUYỀN TÍNH LẠI MỖI LẦN GIAO từ vé phiên (Bearer) — không dùng bản chụp lúc đăng ký: vé hết hạn ⇒ `end expired`; phiên bị thu hồi (đổi mật khẩu,
 *      đổi vai, khoá, đăng xuất) ⇒ `end revoked`; vai bổ sung bị thu hồi giữa chừng ⇒ ngừng giao tin theo quyền đó ngay lần thăm dò sau (đọc
 *      user_role_assignments không đệm). Luồng chỉ mở bằng phiên Bearer (khoá API / cách xác thực khác ⇒ 403).
 *   2. KHÔNG HỔNG KHI GIAO DỊCH GHI XONG LỆCH THỨ TỰ: id cấp lúc chèn, giao dịch xong sau có thể mang id nhỏ hơn tin đã giao. Mỗi lần thăm dò chỉ giao
 *      dãy tin mà không còn giao dịch nào đang mở trong CSDL này cũ hơn giao dịch đã ghi tin (pg_stat_activity.backend_xid); tin đầu tiên chưa "chắc" thì dừng, chờ lượt sau.
 *      Giữ quá `settleMaxMs` (một giao dịch dài không liên quan giữ ảnh chụp) ⇒ giao luôn và ghi cảnh báo — đánh đổi có chủ ý, không treo luồng mãi.
 *   3. CON TRỎ NỐI LẠI: `Last-Event-ID` = id tin cuối đã nhận ⇒ giao tiếp từ đó, không lặp, không sót. Con trỏ không thuộc đơn vị / không còn / cũ hơn
 *      cửa sổ `replayMs` (mặc định 7 ngày) ⇒ `event: reset` { reason, cursor } rồi giao từ hiện tại — client phải tải lại danh sách (core.notify.mine),
 *      không bao giờ mất tin trong im lặng.
 */
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { withKnownTenant } from './security/tenant-bind.js';
import { sql } from 'kysely';
import { db } from '../db/client.js';
import { authOf, effectivePermissionsWithTenantRoles, externalSessionPermissions, requireAuthenticated, type Permission } from './auth.js';
import type { Role } from './roles.js';
import { loadExtraAuthz } from './security/role-assignments.js';
import { checkSession } from './security/session-state.js';
import { verifySession } from './security/tokens.js';
import { Errors } from './errors.js';
import { audiencesOf } from './notify.js';
import { currentRequest, withRequestContext } from './request-context.js';

/**
 * Options of the notification SSE stream: poll interval, heartbeat interval and maximum stream lifetime (ms).
 * @bizcity-role CTR RNT
 */
export interface NotificationStreamOptions { pollMs?: number; heartbeatMs?: number; maxMs?: number; replayMs?: number; settleMaxMs?: number }
/**
 * Concurrent notification streams allowed per user (per process).
 * @bizcity-role GRD RNT
 */
export const STREAM_MAX_PER_USER = 5;
const DEFAULTS = { pollMs: 2_000, heartbeatMs: 25_000, maxMs: 15 * 60_000, replayMs: 7 * 24 * 3600_000, settleMaxMs: 30_000 };
const CURSOR_RE = /^\d{1,18}$/;
const open = new Map<string, number>();

/**
 * Một thông báo trên luồng (khớp NotificationRow của core.notify.mine, không có cờ đã đọc).
 * @bizcity-role CTR UIX
 */
export interface StreamNotification { id: string; source: string; title: string; body: string | null; link: string | null; createdAt: string; settled?: boolean }

/**
 * Thông báo người dùng thấy được có id > `after` (tăng dần, tối đa `limit`). Cùng điều kiện người nhận với myNotifications (notify.ts).
 * @bizcity-role UIX DAT
 */
export async function notificationsAfter(tenantId: string, userId: string, permissions: readonly string[], after: string, limit = 100): Promise<StreamNotification[]> {
  const perms = permissions.length ? [...permissions] : [''];
  // [2026-12-28 07:39 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: settled = không còn giao dịch nào đang mở TRONG CSDL NÀY có xid cũ hơn (hoặc bằng) giao dịch đã ghi dòng ⇒ không còn id nhỏ hơn sắp xuất hiện.
  //   Không dùng xmin của ảnh chụp: xid tính chung cả máy chủ Postgres, một giao dịch dài ở CSDL khác sẽ giữ mọi luồng (đo được ở máy thử dùng chung).
  //   pg_stat_activity chỉ cho thấy backend_xid của phiên cùng vai CSDL (hoặc có pg_read_all_stats): bên ghi thông báo chạy vai khác thì không được bảo vệ.
  const r = await sql<{ id: string; source: string; title: string; body: string | null; link: string | null; created_at: Date; settled: boolean }>`
    SELECT n.id::text, n.source, n.title, n.body, n.link, n.created_at,
           NOT EXISTS (SELECT 1 FROM pg_stat_activity a WHERE a.datname = current_database() AND a.pid <> pg_backend_pid()
                          AND a.backend_xid IS NOT NULL AND age(a.backend_xid) >= age(n.xmin)) AS settled
      FROM notifications n
     WHERE n.tenant_id = ${tenantId} AND n.id > ${after}::bigint
       AND (n.recipient_user_id = ${userId} OR n.audience_permission = ANY(${perms}::text[]))
     ORDER BY n.id LIMIT ${limit}`.execute(db);
  return r.rows.map((x) => ({ id: x.id, source: x.source, title: x.title, body: x.body, link: x.link, createdAt: new Date(x.created_at).toISOString(), settled: x.settled }));
}

// [2026-12-28 07:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: quyền hiện tại từ vé phiên, mỗi lần giao (cùng đường Bearer của resolveAuth ở auth.ts, nhưng vai bổ sung đọc thẳng CSDL, không đệm)
type Scope = { ok: true; permissions: ReadonlySet<Permission> } | { ok: false; reason: 'expired' | 'revoked' };
async function currentScope(token: string, userId: string, tenantId: string): Promise<Scope> {
  const claims = await verifySession(token);
  if (!claims) return { ok: false, reason: 'expired' };
  if (claims.sub !== userId || String(claims.tid) !== tenantId) return { ok: false, reason: 'revoked' };
  // [2026-12-28 11:25 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — kiểm lại phiên của luồng SSE trong đơn vị của vé (có thể chạy từ hẹn giờ ngoài ngữ cảnh yêu cầu; RLS đóng khi thiếu đơn vị, 0039)
  const s = await withKnownTenant(db, tenantId, () => checkSession(claims.sub, claims.sv ?? 0, db, claims.ssn));
  if (!s.valid) return { ok: false, reason: 'revoked' };
  const extra = await loadExtraAuthz(claims.sub, db);
  if (claims.perms) return { ok: true, permissions: externalSessionPermissions(claims.perms, claims.role as Role, extra.deny) }; // [2026-12-29 10:13 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A2 — cùng phép trừ Cấm với resolveAuth
  return { ok: true, permissions: effectivePermissionsWithTenantRoles([...new Set<Role>([claims.role as Role, ...extra.roles])], extra) };
}

const cursorOf = (req: FastifyRequest, noun: string): string | null => {
  const h = req.headers['last-event-id'];
  const q = (req.query as Record<string, unknown> | undefined)?.after;
  const v = typeof h === 'string' && h ? h : typeof q === 'string' && q ? q : null;
  if (v === null) return null;
  if (!CURSOR_RE.test(v)) throw Errors.validation(`Last-Event-ID / after phải là số id ${noun}`, { field: 'after' });
  return v;
};

// [2026-12-29 03:47 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10 luồng sự kiện miền: tách vòng SSE của chuông thành một bộ phục vụ dùng chung (serveSse) để luồng sự kiện miền
//   dùng lại ĐÚNG các bảo đảm đã có test (quyền tính lại mỗi lần giao, phiên Bearer, chờ giao dịch cũ, con trỏ nối lại / reset), không viết vòng thứ hai.
/**
 * One feed served by `serveSse`: how to read the newest cursor, check a resume cursor, and fetch the items after a cursor that the current scope may see.
 * @bizcity-role CTR RNT
 */
export interface SseFeed<T extends { id: string; settled?: boolean }> {
  /** Name used in limits and log events, e.g. `notifications`. */
  name: string;
  /** Vietnamese noun for error messages, e.g. `thông báo`. */
  noun: string;
  /** SSE `event:` name of each item. */
  event: string;
  head(tenantId: string): Promise<string>;
  /** Resume cursor: null ⇒ not in this tenant (unknown); `old` ⇒ older than the replay window. */
  cursorAge(tenantId: string, cursor: string, replayMs: number): Promise<{ old: boolean } | null>;
  /** Items with id > cursor visible to the current scope, ascending, with `settled` (no older open transaction can still write a smaller id). */
  fetchAfter(a: { tenantId: string; userId: string; permissions: ReadonlySet<Permission> }, cursor: string): Promise<T[]>;
  /** Payload sent for one item (`settled` is never sent). */
  payload(item: T): unknown;
}

/**
 * Serve one SSE stream of `feed` for the signed-in user: session-only (Bearer), per-user stream cap, scope re-checked on every delivery,
 * gap-free resume with `Last-Event-ID` / `?after=`, explicit `reset` for an unknown or too-old cursor.
 * @bizcity-role RNT GRD
 */
export async function serveSse<T extends { id: string; settled?: boolean }>(req: FastifyRequest, reply: FastifyReply, opts: NotificationStreamOptions, feed: SseFeed<T>): Promise<void> {
  const o = { ...DEFAULTS, ...opts };
  // ── Kiểm lúc đăng ký ──
  const a = authOf(req);
  const m = /^user:(\d{1,18})$/.exec(a.actor);
  if (a.kind !== 'user' || !m) throw Errors.forbidden(`Chỉ người dùng mới có luồng ${feed.noun}`);
  // [2026-12-28 07:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: quyền tính lại mỗi lần giao từ vé phiên ⇒ luồng cần phiên Bearer (xác thực khác không kiểm lại được ⇒ từ chối, không giao theo bản chụp)
  const bearer = /^Bearer (.+)$/.exec(String(req.headers.authorization ?? ''))?.[1];
  if (!bearer) throw Errors.forbidden(`Luồng ${feed.noun} cần phiên đăng nhập (Authorization: Bearer)`);
  const userId = m[1]!;
  const tenantId = a.tenantId;
  const given = cursorOf(req, feed.noun);
  const key = `${feed.name}:${currentRequest()?.siteId ?? ''}:${tenantId}:${userId}`;
  if ((open.get(key) ?? 0) >= STREAM_MAX_PER_USER) throw Errors.rateLimited(`Tối đa ${STREAM_MAX_PER_USER} luồng ${feed.noun} cùng lúc mỗi người`);
  const base = currentRequest();
  const inTenant = <R>(fn: () => Promise<R>): Promise<R> =>
    withRequestContext({ ...(base ?? { requestId: `sse-${userId}-${Date.now()}`, correlationId: `sse-${userId}` }), tenantId }, fn);
  // [2026-12-28 07:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: con trỏ nối lại phải là tin của đơn vị này, còn trong cửa sổ replayMs; không thì reset tường minh
  let reset: { reason: 'cursor_unknown' | 'cursor_too_old' } | null = null;
  if (given) {
    const row = await inTenant(() => feed.cursorAge(tenantId, given, o.replayMs));
    if (!row) reset = { reason: 'cursor_unknown' }; else if (row.old) reset = { reason: 'cursor_too_old' };
  }
  let cursor = given && !reset ? given : await inTenant(() => feed.head(tenantId));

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
  if (reset) send('reset', { ...reset, cursor });
  send('ready', { cursor });
  let heldSince: { id: string; at: number } | null = null;

  // ── Kiểm mỗi lần giao ──
  const tick = async (): Promise<void> => {
    if (closed) return;
    try {
      await inTenant(async () => {
        const u = await sql<{ active: boolean }>`SELECT is_active AS active FROM users WHERE id = ${userId}::bigint AND tenant_id = ${tenantId}::bigint`.execute(db);
        if (!u.rows[0]?.active) { end('inactive'); return; }
        // [2026-12-28 07:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB10-R2: quyền của lần giao này, không phải bản chụp lúc đăng ký
        const sc = await currentScope(bearer, userId, tenantId);
        if (!sc.ok) { end(sc.reason); return; }
        const items = await feed.fetchAfter({ tenantId, userId, permissions: sc.permissions }, cursor);
        for (const it of items) {
          if (it.settled === false) {
            if (heldSince?.id !== it.id) heldSince = { id: it.id, at: Date.now() };
            if (Date.now() - heldSince.at < o.settleMaxMs) break;
            req.log?.warn?.({ evt: 'bizcity.sse.settle_timeout', feed: feed.name, id: it.id }, `Luồng ${feed.noun}: giao dịch cũ còn mở quá lâu — giao tin chưa chắc thứ tự`);
          }
          heldSince = null;
          send(feed.event, feed.payload(it), it.id); cursor = it.id;
        }
      });
    } catch (err) {
      req.log?.warn?.({ err, evt: 'bizcity.sse.poll_failed', feed: feed.name }, `Luồng ${feed.noun}: lỗi đọc, sẽ thử lại`);
    }
    if (!closed) timers.poll = setTimeout(() => { void tick(); }, o.pollMs);
  };
  const beat = () => { write(': ping\n\n'); if (!closed) timers.beat = setTimeout(beat, o.heartbeatMs); };
  timers.beat = setTimeout(beat, o.heartbeatMs);
  timers.life = setTimeout(() => end('reconnect'), o.maxMs);
  await tick();
}

const notificationFeed: SseFeed<StreamNotification> = {
  name: 'notifications', noun: 'thông báo', event: 'notification',
  head: async (tenantId) => String((await sql<{ m: string }>`SELECT coalesce(max(id), 0)::text AS m FROM notifications WHERE tenant_id = ${tenantId}`.execute(db)).rows[0]?.m ?? '0'),
  cursorAge: async (tenantId, cursor, replayMs) => (await sql<{ old: boolean }>`SELECT created_at < now() - make_interval(secs => ${replayMs / 1000}) AS old
      FROM notifications WHERE tenant_id = ${tenantId} AND id = ${cursor}::bigint`.execute(db)).rows[0] ?? null,
  fetchAfter: async ({ tenantId, userId, permissions }, cursor) => {
    const can = (p: never) => permissions.has(p);
    return notificationsAfter(tenantId, userId, await audiencesOf(db, tenantId, can), cursor);
  },
  payload: ({ settled: _s, ...out }) => out,
};

/**
 * Mount `GET /api/v1/notifications/stream`: Server-Sent Events of the signed-in user's in-app notifications, scope checked at subscribe and on every delivery, resumable with `Last-Event-ID`.
 * @bizcity-role UIX RNT
 */
export async function mountNotificationStreamRoutes(app: FastifyInstance, opts: NotificationStreamOptions = {}): Promise<void> {
  // @bizcity-route: luồng SSE (text/event-stream) — không phải thao tác nghiệp vụ, không qua phong bì ok()
  app.get('/api/v1/notifications/stream', {
    preHandler: requireAuthenticated(),
    schema: { tags: ['Hệ thống'], summary: 'Luồng SSE chuông thông báo của người đăng nhập; nối lại bằng Last-Event-ID' },
  }, async (req, reply) => serveSse(req, reply, opts, notificationFeed));
}

/**
 * Number of open notification streams (all users, this process) — for tests and metrics.
 * @bizcity-role TST RNT
 */
export const openNotificationStreams = (): number => openSseStreams('notifications');
/**
 * Number of open SSE streams of one feed (all users, this process) — for tests and metrics.
 * @bizcity-role TST RNT
 */
export const openSseStreams = (feed: string): number => [...open.entries()].filter(([k]) => k.startsWith(`${feed}:`)).reduce((s, [, n]) => s + n, 0);
