// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 08:29 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB15-R2 (phần "giới hạn tốc độ chung", điều phối chuyển từ OB-L4): giới hạn yêu cầu chung trong
//   đường ống yêu cầu — theo đơn vị + theo người gọi (phiên / khoá API) + theo IP cho khách chưa xác thực. Bật tuỳ chọn (createServer({ rateLimit })).
//   Không thay bộ hãm đăng nhập (auth-policy: hãm theo IP / email + khoá tài khoản) — đây là giới hạn lưu lượng, chồng lên, không trùng.
//   IP chỉ lấy từ socket; X-Forwarded-For chỉ được đọc khi socket là một proxy trong danh sách tin cậy đã khai (mặc định rỗng ⇒ không bao giờ tin).
//   Lưu trong tiến trình mặc định: nhiều bản API ⇒ mỗi bản đếm riêng (giới hạn thực tế = số bản × giới hạn) — cần store dùng chung (RateLimitStore).
/**
 * General request rate limit for the server pipeline (OB15-R2).
 *
 *   registerRateLimit(app, { trustedProxies: ['10.0.0.5'], groups: [{ name: 'reports', prefix: '/api/v1/reports/', limits: { principal: 30 } }] });
 *
 * - Authenticated requests count against the caller (session id, else actor) and against the caller's tenant.
 * - Anonymous requests (no credentials) count against the client IP. Requests whose credentials fail (401) also count against the IP,
 *   in a separate bucket, so a caller spraying bad tokens is slowed without touching signed-in users behind the same NAT.
 * - Health / readiness / metrics routes, CORS preflight, routes with `config.rateLimit === false` and anything outside `/api/v1/` and `/mcp` are exempt.
 * - Over the limit ⇒ 429 `RATE_LIMITED` in the standard error envelope with `details.retryAfter` (seconds) and a `Retry-After` header.
 * - Storage is in-process by default. Several API instances each keep their own counters: pass a shared `store` for a cluster-wide limit.
 * @bizcity-role GRD RNT
 */
import { isIP } from 'node:net';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ERROR_CODES } from '@bizcity/contracts';
import { AppError } from './errors.js';
import { isCorsPreflight } from './auth.js';

/** Requests allowed per window for each bucket kind. `0` or a missing value ⇒ that bucket kind is not limited. */
export interface RateLimits {
  /** Per authenticated caller (session, else user / API key). */
  principal?: number;
  /** Per tenant, summed over all its callers. */
  tenant?: number;
  /** Per client IP for anonymous requests, and (separately) for requests whose credentials were rejected. */
  anonymousIp?: number;
}

/** A route group with its own limits (and its own counters). The first group whose prefix matches the route wins. `limits: false` ⇒ exempt. */
export interface RateLimitGroup {
  name: string;
  /** Matched against the route pattern (`req.routeOptions.url`), e.g. `/api/v1/reports/`. */
  prefix: string;
  limits: RateLimits | false;
}

/** Counter storage. `hit` adds one and returns the count in the current window and when the window resets; `peek` reads without adding. */
export interface RateLimitStore {
  hit(key: string, windowMs: number, nowMs: number): { count: number; resetAtMs: number } | Promise<{ count: number; resetAtMs: number }>;
  peek(key: string, nowMs: number): { count: number; resetAtMs: number } | null | Promise<{ count: number; resetAtMs: number } | null>;
}

export interface RateLimitOptions {
  /** Window length. Default 60 000 ms. */
  windowMs?: number;
  /** Limits of the default group. Defaults: `DEFAULT_RATE_LIMITS`. */
  limits?: RateLimits;
  /** Extra route groups, tried in order before the default group. */
  groups?: readonly RateLimitGroup[];
  /** Route patterns that are never limited. Default: health, readiness, `/metrics`. Replaces the default list when given. */
  exempt?: readonly string[];
  /** Proxies whose X-Forwarded-For is believed: exact IPs or IPv4 CIDR (`10.0.0.0/8`). Default empty ⇒ X-Forwarded-For is ignored. */
  trustedProxies?: readonly string[];
  /** Counter storage. Default: in-process (`memoryRateLimitStore()`). */
  store?: RateLimitStore;
  /** Clock (tests). */
  now?: () => number;
}

/** Defaults when rate limiting is turned on: generous enough for an interactive UI, low enough to stop a runaway script. */
export const DEFAULT_RATE_LIMITS: Readonly<Required<RateLimits>> = Object.freeze({ principal: 600, tenant: 3000, anonymousIp: 120 });
/** Routes that are never limited by default (probes must keep answering while a tenant is throttled). */
export const DEFAULT_RATE_LIMIT_EXEMPT: readonly string[] = Object.freeze(['/api/v1/system/health', '/api/v1/system/health/ready', '/metrics']);

/**
 * In-process fixed-window counters. Expired windows are swept lazily every 1 000 hits.
 * @bizcity-role RNT
 */
export function memoryRateLimitStore(): RateLimitStore {
  const m = new Map<string, { count: number; resetAtMs: number }>();
  let hits = 0;
  return {
    hit(key, windowMs, nowMs) {
      if (++hits % 1000 === 0) for (const [k, v] of m) if (v.resetAtMs <= nowMs) m.delete(k);
      let e = m.get(key);
      if (!e || e.resetAtMs <= nowMs) { e = { count: 0, resetAtMs: nowMs + windowMs }; m.set(key, e); }
      e.count += 1;
      return { count: e.count, resetAtMs: e.resetAtMs };
    },
    peek(key, nowMs) {
      const e = m.get(key);
      return e && e.resetAtMs > nowMs ? { count: e.count, resetAtMs: e.resetAtMs } : null;
    },
  };
}

const v4 = (ip: string): number | null => {
  const p = ip.split('.');
  if (p.length !== 4) return null;
  let n = 0;
  for (const x of p) { if (!/^\d{1,3}$/.test(x) || Number(x) > 255) return null; n = n * 256 + Number(x); }
  return n;
};
/** Strip the IPv4-mapped IPv6 prefix so `::ffff:10.0.0.5` matches `10.0.0.5`. */
const norm = (ip: string): string => (ip.startsWith('::ffff:') && v4(ip.slice(7)) !== null ? ip.slice(7) : ip).trim();

/**
 * Whether `ip` is one of `trusted` (exact IP, or IPv4 CIDR). Pure.
 * @bizcity-role GRD
 */
export function isTrustedProxy(ip: string, trusted: readonly string[]): boolean {
  const a = norm(ip);
  for (const t of trusted) {
    const [base = '', bits] = t.split('/');
    if (bits === undefined) { if (norm(base) === a) return true; continue; }
    const n = v4(a); const b = v4(base); const k = Number(bits);
    if (n === null || b === null || !Number.isInteger(k) || k < 0 || k > 32) continue;
    const mask = k === 0 ? 0 : (0xffffffff << (32 - k)) >>> 0;
    if (((n & mask) >>> 0) === ((b & mask) >>> 0)) return true;
  }
  return false;
}

/**
 * Client IP: the socket address, unless the socket is a trusted proxy — then the right-most X-Forwarded-For entry that is not itself a trusted proxy.
 * An entry that is not an IP address stops the walk: the socket address is used, so the caller is still counted. Never reads X-Forwarded-For when `trusted` is empty. Pure.
 * @bizcity-role GRD
 */
export function clientIp(socketIp: string | undefined, forwardedFor: string | string[] | undefined, trusted: readonly string[]): string {
  const sock = norm(socketIp ?? 'unknown');
  if (!trusted.length || !isTrustedProxy(sock, trusted) || !forwardedFor) return sock;
  const hops = (Array.isArray(forwardedFor) ? forwardedFor.join(',') : forwardedFor).split(',').map((x) => norm(x)).filter(Boolean);
  for (let i = hops.length - 1; i >= 0; i--) { const h = hops[i]!; if (!isTrustedProxy(h, trusted)) return isIP(h) ? h : sock; } // [2026-12-29 03:16 AM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE — req.ip cũng dùng hàm này: giá trị rác không được thành "địa chỉ"
  return hops[0] ?? sock;
}

type Scope = 'principal' | 'tenant' | 'anonymousIp';

/**
 * Register the general rate limit on `app`. Call BEFORE `authPlugin` is registered: the anonymous / IP check runs ahead of authentication,
 * the per-caller and per-tenant check runs after it (preParsing, before the body is read).
 * @bizcity-role GRD RNT
 */
export function registerRateLimit(app: FastifyInstance, opts: RateLimitOptions = {}): void {
  const windowMs = opts.windowMs ?? 60_000;
  const base: RateLimits = { ...DEFAULT_RATE_LIMITS, ...(opts.limits ?? {}) };
  const groups = opts.groups ?? [];
  const exempt = new Set(opts.exempt ?? DEFAULT_RATE_LIMIT_EXEMPT);
  const trusted = opts.trustedProxies ?? [];
  const store = opts.store ?? memoryRateLimitStore();
  const now = opts.now ?? Date.now;

  /** Group of this request, or null when the request is not limited at all. */
  const groupOf = (req: FastifyRequest): { name: string; limits: RateLimits } | null => {
    const path = req.url.split('?')[0] ?? '';
    if (!path.startsWith('/api/v1/') && path !== '/mcp') return null;
    const route = req.routeOptions?.url;
    if (route && exempt.has(route)) return null;
    if ((req.routeOptions?.config as { rateLimit?: unknown } | undefined)?.rateLimit === false) return null;
    if (isCorsPreflight(req)) return null;
    for (const g of groups) if (route?.startsWith(g.prefix)) return g.limits === false ? null : { name: g.name, limits: { ...base, ...g.limits } };
    return { name: 'default', limits: base };
  };
  const tooMany = (scope: Scope, resetAtMs: number): AppError => {
    const retryAfter = Math.max(1, Math.ceil((resetAtMs - now()) / 1000));
    return new AppError(ERROR_CODES.RATE_LIMITED, 'Quá nhiều yêu cầu trong thời gian ngắn — thử lại sau', 429, { retryAfter, limit: scope });
  };
  const hasCredentials = (req: FastifyRequest): boolean => Boolean(req.headers.authorization || req.headers['x-api-key']);
  const ipOf = (req: FastifyRequest): string => clientIp(req.socket?.remoteAddress, req.headers['x-forwarded-for'], trusted);

  // Before authentication: anonymous ⇒ count against the IP; with credentials ⇒ refuse early only if this IP already used up its failed-auth budget.
  app.addHook('onRequest', async (req) => {
    const g = groupOf(req);
    if (!g || !g.limits.anonymousIp) return;
    const ip = ipOf(req);
    if (!hasCredentials(req)) {
      const r = await store.hit(`${g.name}:ip:${ip}`, windowMs, now());
      if (r.count > g.limits.anonymousIp) throw tooMany('anonymousIp', r.resetAtMs);
      return;
    }
    const f = await store.peek(`${g.name}:ipfail:${ip}`, now());
    if (f && f.count >= g.limits.anonymousIp) throw tooMany('anonymousIp', f.resetAtMs);
  });
  // After authentication: per caller and per tenant.
  app.addHook('preParsing', async (req, _reply, payload) => {
    const auth = req.auth;
    if (!auth) return payload;
    const g = groupOf(req);
    if (!g) return payload;
    const t = now();
    if (g.limits.principal) {
      const who = auth.sessionId ? `ssn:${auth.sessionId}` : auth.actor;
      const r = await store.hit(`${g.name}:p:${auth.tenantId}:${who}`, windowMs, t);
      if (r.count > g.limits.principal) throw tooMany('principal', r.resetAtMs);
    }
    if (g.limits.tenant) {
      const r = await store.hit(`${g.name}:t:${auth.tenantId}`, windowMs, t);
      if (r.count > g.limits.tenant) throw tooMany('tenant', r.resetAtMs);
    }
    return payload;
  });
  // Credentials rejected ⇒ one more failure for this IP.
  app.addHook('onResponse', async (req, reply) => {
    if (reply.statusCode !== 401 || !hasCredentials(req)) return;
    const g = groupOf(req);
    if (!g || !g.limits.anonymousIp) return;
    await store.hit(`${g.name}:ipfail:${ipOf(req)}`, windowMs, now());
  });
}
