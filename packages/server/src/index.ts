// @bizcity-layer S server
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-11 11:39 PM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-05 05:05 PM Johnny Chu - Chu Hoàng Anh] UAR-01 (S004-W3-1, ADR-0012, docs/uar/20 §4–§5) — @bizcity/server: lối vào DUY NHẤT để chạy app trên lõi.
//   Lắp từ mảnh lõi đã có (mountActions, request-context, error handler, authPlugin, planModules, registerModules, readRegistry / decideLoad, pendingMigrations,
//   core.meta.*), không viết lại engine. App không còn tự dựng Fastify, health, thứ tự shutdown.
//   Luật: start KHÔNG migrate, KHÔNG cài module (thao tác riêng, vai riêng); config được kiểm TRƯỚC khi nạp phần lõi có side effect lúc import (env, pool).
/**
 *   import { createServer } from '@bizcity/server';
 *   const server = await createServer({ modules, actions, migrations: [{ name: 'my-app', dir: '…/migrations' }] });
 *   await server.start({ port: 4100 });          // listen; trạng thái READY / DEGRADED; GET /api/v1/system/health(/ready)
 *   …
 *   await server.close();                        // DRAINING → đóng HTTP → đóng pool → STOPPED
 */
import type { FastifyInstance } from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { UarError, type UarCode } from './errors.js';
import { computeLock, verifyLock, type AppLock } from './lock.js';
import { genReqId, registerObservability } from './observability.js';
import type { AppLoop } from './lease.js';
import type { InstallOptions, InstallReport, UninstallReport } from '@bizcity/platform/core/module-lifecycle';
import type { ModuleMigrations, PlanHost } from '@bizcity/platform/core/module-plan';
// [2026-12-31 04:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 — readinessEvent: probes drive READY ⇄ DEGRADED (L-329)
import { acceptsTraffic, decideInstance, readinessEvent, type InstanceEvent, type InstanceState } from './state.js';
import { egressConfig, installEgressGuard, type EgressConfig, type EgressMode } from '@bizcity/platform/core/egress';
import type { ConsoleOptions } from './console.js';

export { UarError, type UarCode } from './errors.js';
export type { ConsoleOptions } from './console.js';
// [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — the role actions the console mounts: reads only (list, matrix, effective)
const CONSOLE_ROLE_READS = new Set(['core.roles.list', 'core.roles.matrix', 'core.roles.effective']);
// [2026-12-29 11:06 AM Johnny Chu - Chu Hoàng Anh] OB-L1 OB03-R3 — the rules editor (owner approved 2026-12-29): one role read (rules + version) and ONE write, core.roles.update (users:write;
//   high-risk changes need step-up, L-270). Create / archive / restore / assign / revoke stay off this path.
const CONSOLE_ROLE_EDIT = new Set(['core.roles.get', 'core.roles.update']);
export { computeLock, verifyLock, lockDigest, canonicalJson, type AppLock, type LockInput } from './lock.js';
// [2026-12-10 11:51 PM Johnny Chu - Chu Hoàng Anh] UAR-06a (AT-32)
export { INSTANCE_EXPORT_FORMAT, instanceArtifact, localInstancePgTools, type InstanceArtifact, type InstanceExportManifest, type InstancePgTools, type ExportInstanceOptions, type RestoreInstanceOptions, type RestoreInstanceReport } from './instance-transfer.js';
export { genReqId, metricsTokenOk } from './observability.js';
export { leased, withLease, LEASE_CLASS, type AppLoop, type LeasePool, type LeaseResult } from './lease.js';
export { decideInstance, acceptsTraffic, type InstanceState, type InstanceEvent } from './state.js';
// [2026-12-07 06:00 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-21 — module gửi ra ngoài bằng socket riêng (không fetch / http) gọi assertEgress trước khi gửi
export { assertEgress, egressMode, egressStats, EgressConfigError, EgressNeutralizedError, type EgressKind, type EgressMode } from '@bizcity/platform/core/egress';

/**
 * Module chạy trên Runner — ModuleDef của `@bizcity/module-sdk` thoả kiểu này.
 * @bizcity-role RNT CTR
 */
export interface ServerModule {
  manifest: { key: string; version: string; label?: string };
  requires?: { core?: string; modules?: Record<string, string> };
  actions?: readonly unknown[];
  lifecycle?: { health?: (ctx: never) => unknown };
  // [2026-12-27 01:04 PM Johnny Chu - Chu Hoàng Anh] L-255 — MỘT kiểu ModuleMigrations cho LifecycleModule, ModuleExtension và ServerModule: LANES 142 mở rộng hai chỗ, bỏ sót ServerModule ⇒ ModuleDef không còn gán được cho ServerModule (open-cake vỡ kiểu).
  migrations?: ModuleMigrations;
  dir?: string;
}

/**
 * Options for `createServer`: statically imported modules, extra actions, app migration sources, an extension hook, the profile, the artifact root and the logger.
 * @bizcity-role RNT CTR
 */
export interface CreateServerOptions {
  /** Module đã import TĨNH (không quét thư mục). Đã cài bằng thao tác riêng (`installModules`) — start chỉ kiểm, không cài. */
  modules?: readonly ServerModule[];
  /** Action ngoài module (của app, hoặc action lõi app muốn mở). `core.meta.*` + `core.module.*` server tự gắn. */
  actions?: readonly unknown[];
  /** Nguồn migration của app (ngoài lõi). Readiness báo chưa sẵn sàng khi còn tệp chưa áp — start không tự áp. */
  migrations?: readonly { name: string; dir: string }[];
  /** Lối mở rộng có kiểm: route ngoài action (HMAC ingress, octet-stream…). Chạy sau khi gắn context / auth / error, trước listen. */
  extend?: (app: FastifyInstance) => void | Promise<void>;
  /** Hồ sơ: 'production' bắt băm module khớp sổ, cấm module chưa cài. Mặc định theo NODE_ENV. */
  profile?: 'production' | 'dev';
  // [2026-12-07 09:40 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-05 — gốc artifact: có ⇒ thư mục mã / migration của module (sau khi giải symlink) phải nằm trong gốc. Mặc định OPENSILK_ROOT; không có ⇒ chỉ chặn symlink thoát.
  /** Gốc artifact (thư mục đã triển khai). Module có `dir` / `migrations` ngoài gốc ⇒ production từ chối (UAR_MODULE_ESCAPE). Mặc định `OPENSILK_ROOT`. */
  root?: string;
  /** Logger của Fastify. `true` ⇒ logger của lõi (loggerOptions: service / version / commit, che dữ liệu, tệp lỗi theo ngày nếu có LOG_DIR); object ⇒ dùng nguyên; mặc định tắt. */
  logger?: boolean | object;
  // [2026-12-06 01:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01b — tên dịch vụ trong log / truy vết (mặc định: id app trong lock, không thì 'app') và phiên bản app ghi đè version đọc từ package (lõi cài làm gói đọc sai chỗ).
  service?: string;
  version?: string;
  // [2026-12-06 01:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01b — quan sát mọi yêu cầu (X-Request-Id, traceparent, log 'xong yêu cầu', bizcity_http_*, GET /metrics). Mặc định bật; false ⇒ app tự lo. `metricsRoute: false` bỏ riêng /metrics.
  observability?: boolean | { metricsRoute?: boolean };
  // [2026-12-06 01:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01b — bật truy vết OpenTelemetry của lõi (initTracing; vô hiệu khi OTEL_SDK_DISABLED=true) và gửi nốt span khi đóng. Mặc định bật.
  tracing?: boolean;
  // [2026-12-06 01:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01b — chạy runtime sự kiện của lõi (dispatcher 1 giây + đồng hồ 1 phút, từng site, SKIP LOCKED) sau khi listen; dừng và chờ việc đang chạy ở close(). Mặc định tắt: chỉ app dùng sự kiện / outbox mới bật.
  events?: boolean;
  // [2026-12-06 03:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01c — vòng nền của app (thay setInterval): đăng ký vào runtime sự kiện của lõi (registerEventLoop), cần `events: true`.
  //   Vòng chưa tự claim dòng thì bọc `leased(tên, run)` để nhiều bản API không chạy trùng lượt.
  loops?: readonly AppLoop[];
  // [2026-12-05 09:10 PM Johnny Chu - Chu Hoàng Anh] UAR-02a — lockfile đã khoá (nội dung bizcity.lock.json). Có ⇒ tính lại và so: lệch ở production ⇒ UAR_LOCK_DRIFT (không chạy), ở dev ⇒ cảnh báo trong readiness.
  lock?: AppLock;
  // [2026-12-08 01:00 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-31 — Distribution app dựng trên (id, phiên bản, thư mục gói đã cài): vào lock tính lại lúc start để so với khối distribution đã khoá.
  distribution?: { id: string; version: string; dir?: string } | null;
  // [2026-12-06 12:37 AM Johnny Chu - Chu Hoàng Anh] UAR-05B V1 — app góp kiểm vào readiness của lõi (vd open-ketoan: trigger bảo vệ sổ còn, CSDL ghi được) thay vì tự gắn route health thứ hai
  /** Kiểm sẵn sàng riêng của app, chạy mỗi lần readiness. Kết quả nằm ở `checks['app:<name>']`; `level: 'fail'` (mặc định) ⇒ 503. */
  readinessChecks?: readonly AppReadinessCheck[];
  // [2026-12-06 12:37 AM Johnny Chu - Chu Hoàng Anh] UAR-05B V2 — app tự giữ `core.module.*` (chính sách riêng, vd module bắt buộc không tắt được) ⇒ `false`: lõi không gắn MODULE_ACTIONS
  /** Gắn action màn Phân hệ của lõi (`core.module.list / enable / disable`). Mặc định `true`; `false` khi app có bản riêng cùng mã. */
  moduleActions?: boolean;
  // [2026-12-07 Johnny Chu - Chu Hoàng Anh] ADR-0015 (UAR-AT-23) — SelfFix: lõi gắn core.repair.list / plan / apply (quyền conformance:run); `false` ⇒ không gắn
  repairActions?: boolean;
  // [2026-12-07 Johnny Chu - Chu Hoàng Anh] UAR-AT-26 — 30-TUONG-THICH §2 "server tự mount core.meta.* + inspector": lõi gắn action ĐỌC của Bàn soi (`core.inspect.*`, quyền devtools:read;
  //   INSPECTOR tắt ⇒ lõi trả enabled:false). Không gắn `core.inspect.sample` (action ghi — công cụ vận hành). Thiếu ⇒ open-cake trên Runner hỏng test Bàn soi.
  /** Gắn action đọc của Bàn soi (`core.inspect.traces / trace / caches / links / pack`). Mặc định `true`; `false` khi app tự gắn route cùng đường dẫn (vd `mountCoreReads` cũ của open-cake). */
  inspectorActions?: boolean;
  // [2026-12-29 10:36 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A5 — báo trước, chặn sau: mặc định chỉ cảnh báo
  /** Hand-mounted `/api/v1/*` routes without a permission guard: `warn` (default) logs each one with its source line; `refuse` does not start. */
  unguardedRoutes?: 'warn' | 'refuse';
  // [2026-12-21 07:48 PM Johnny Chu - Chu Hoàng Anh] WSF-1 (ADR-0024) — off by default: an app gains no route it did not ask for
  /** Mount the workspace actions (`core.workspace.*`, `core.duty.*` under `/api/v1/workspace`). Default `false`. */
  workspace?: boolean;
  // [2026-12-28 06:00 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-01b — OpenAPI (OB06-R2, #1048) qua cờ: tắt mặc định như workspace (app không tự có đường không xin); mẫu tarball-app bật
  /** Mount the OpenAPI document of the registered actions: `GET /api/v1/meta/openapi` (envelope) and `GET /api/v1/openapi.json` (raw), filtered by what the caller may call. Default `false`. */
  openapi?: boolean;
  // [2026-12-28 06:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04a — đăng nhập trong cài Lean: gắn AUTH_ACTIONS có sẵn của lõi (không đổi mã auth — OB-L2); tắt mặc định như workspace / openapi
  /** Mount the core sign-in actions (`AUTH_ACTIONS`: `/api/v1/auth/login`, `refresh`, `logout`, `me`, `change-password`, password reset, invites, self-signup — off unless the tenant setting allows it). Default `false`; an app action with the same id wins. With `true` the server also registers the daily session cleanup schedule `core.auth-cleanup` (once per process; an app that registers `AUTH_JOBS` itself is not registered twice). */
  auth?: boolean;
  // [2026-12-30 07:49 PM Johnny Chu - Chu Hoàng Anh] OB-L1 J04 API keys — J04 (OB-L2) FAIL on 0.9.18: an app with auth had no way to create a key. With auth on, the core's key actions are mounted by default
  //   (they need users:write, are closed to keys / MCP / AI, and a key never exceeds its creator's rights); `apiKeys: false` turns them off
  /** With `auth: true`, mount the core API key actions (`API_KEY_ACTIONS`: `GET` / `POST /api/v1/api-keys`, `DELETE /api/v1/api-keys/:id`; `users:write`, not for keys / MCP / AI). Default `true` when `auth` is on; `false` leaves them out. */
  apiKeys?: boolean;
  // [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — J05 (OB-L2) FAIL on 0.9.18: an app with sign-in could not add a user or give one a scoped role (POST /api/v1/users, GET /api/v1/roles → 404).
  //   With auth on, the core's user-admin and role actions are mounted by default (users:read / users:write, closed to keys, MCP and AI); `userAdmin: false` turns them off
  /** With `auth: true`, mount the core user administration (`USER_ADMIN_ACTIONS`: `/api/v1/users` list / get / create / update / lock / unlock / reset-password / sessions / export / invites) and role actions (`ROLE_ACTIONS`: `/api/v1/roles`, assignments `/api/v1/users/:id/roles`, rules, matrix, history). Not for keys / MCP / AI. Default `true` when `auth` is on; `false` leaves them out. An app action with the same id wins. */
  userAdmin?: boolean;
  // [2026-12-28 10:27 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027) — máy chủ web tin cậy, tắt mặc định
  /**
   * Addresses of the reverse proxies in front of the app: exact IPs, or IPv4 CIDR ranges of at least /8. Requests arriving from them take the client address (`req.ip`)
   * from `X-Forwarded-For`; everyone else's header is ignored. One list for the whole server, `rateLimit` included.
   * Defaults to `rateLimit.trustedProxies`, then `BIZCITY_TRUSTED_PROXIES` (comma separated); empty ⇒ off. An invalid entry stops the start.
   */
  trustedProxies?: readonly string[];
  // [2026-12-28 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — console (docs/ui/CONSOLE.md, mockup o1…o8): static files + public API only; off by default like openapi / auth
  /** Serve the Open Backend console under `/console/` (or `console.path`) with a neutral sign-in page at `/signin/`. Only a signed-in user with `console.permission` (default `devtools:read`, admin roles) gets it; everyone else gets the 404 of "console off". Also mounts the core's role reads (`core.roles.list`, `matrix`, `effective`, `get`; `users:write`) and one role write for the rules editor, `core.roles.update` (`users:write`; a change that opens a high-risk permission needs `core.auth.step-up`); no other role write (create, archive, restore, assign, revoke). Default `false`. Needs `auth: true` and `openapi: true`. */
  console?: boolean | ConsoleOptions;
  // [2026-12-30 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 G9 — nơi màn "tạo collection" ghi khai báo ở hồ sơ dev (chủ duyệt Q2 2026-12-30)
  /** Dev profile only: folder where the console's collection draft (`core.migrations.draft` with `write: true`) writes `<table>.collection.mjs`; the app imports it from its entities list and restarts. Unset ⇒ the code is returned to copy. Ignored in production. */
  collectionsDir?: string;
  // [2026-12-31 12:44 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — packed modules the app did not load (loadModuleArtifacts `skipped`), with the reason: core.module.list lists them as not loaded
  /** Modules of `module-artifacts.lock.json` the app skipped at start (`skipped` of `loadModuleArtifacts`), each with its reason. `core.module.list` lists them under `notLoaded`. */
  skippedModules?: readonly { key: string; reason: string }[];
  // [2026-12-28 08:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB15-R2 (ngoại lệ chéo lane, điều phối chuyển): giới hạn tốc độ chung của lõi (core/rate-limit) — tắt mặc định như workspace / openapi / auth
  /** General request rate limit (`core/rate-limit`): per tenant, per caller (session / API key) and per IP for anonymous requests; 429 + Retry-After. Default off; `true` ⇒ defaults; an object ⇒ those options (trusted proxies, route groups, shared store). In-process counters unless a shared `store` is given. */
  rateLimit?: boolean | import('@bizcity/platform/core/rate-limit').RateLimitOptions;
  // [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 slice B (cross-lane exception, OB-L0 2026-12-29) — the M3 services a Lean app used to wire through `extend`; off by default like openapi / auth
  /** Files (OB11): `POST /api/v1/files/link` (signed download link of an attachment), `GET /api/v1/files/dl`, `POST /api/v1/files/link/revoke` and `POST /api/v1/files/upload` for the declared `uploads` targets (none ⇒ every upload is 404). Default `false`. */
  files?: boolean | { uploads?: readonly import('@bizcity/platform/core/file-links-upload').FileUploadTarget[]; quotaBytes?: number; linkTtlSec?: number };
  /** Server-sent event streams (OB10): `GET /api/v1/notifications/stream` and `GET /api/v1/events/stream` (types declared with `defineStreamEvent`). Session only; permission re-checked on every delivery. Default `false`; an object picks one stream with `notifications` / `events: false` and tunes both. */
  streams?: boolean | ({ notifications?: boolean; events?: boolean } & import('@bizcity/platform/core/events-stream').NotificationStreamOptions);
  /** In-app notification reads and settings of the signed-in user (OB13): `GET /api/v1/notifications`, `POST /api/v1/notifications/read`, `GET` / `POST /api/v1/notifications/prefs`. Default `false`; an app action with the same id wins. */
  notifications?: boolean;
  // [2026-12-09 07:46 PM Johnny Chu - Chu Hoàng Anh] S045-13 H1/H2 — chủ dự án chọn: health của lõi theo khuôn BIZCITY-API-v1 (vỏ data / error); app góp trường thông tin bản cài
  /** Trường thêm vào `data` của `/system/health` và `/system/health/ready` (vd phiên bản app, chuẩn, chế độ sổ). Không chạm CSDL; gọi mỗi lần hỏi. */
  healthInfo?: () => Record<string, unknown>;
}

// [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 slice B — the three opt-in M3 services of createServer (files, streams, notifications), each made of core pieces only
// [2026-12-30 05:41 PM Johnny Chu - Chu Hoàng Anh] OB-L3 AUTH-CLEANUP-REG — register core.auth-cleanup once per process; skip when a subscriber with that id is already there (the same object, or the app's own)
async function registerAuthCleanup(): Promise<void> {
  const { AUTH_JOBS, authCleanupSchedule } = await import('@bizcity/platform/core/auth-actions');
  const { listSubscribers } = await import('@bizcity/platform/core/events');
  if (listSubscribers().some((x) => x.id === authCleanupSchedule.id)) return;
  (await import('@bizcity/platform/core/jobs')).registerJobs(AUTH_JOBS);
}
async function notificationActions(own: Set<string>): Promise<unknown[]> {
  const n = await import('@bizcity/platform/core/notify-rules');
  return [n.notifyMineAction, n.notifyReadAction, n.notifyPrefsAction, n.notifyPrefsSetAction].filter((a) => !own.has(a.id));
}
// [2026-12-30 01:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 FILES-ONE-CONFIG — one checked upload configuration for the routes and the list actions (OB-L3 nit on #1229)
async function fileConfigOf(o: NonNullable<CreateServerOptions['files']>) {
  const cfg = typeof o === 'object' ? o : {};
  return (await import('@bizcity/platform/core/file-links-upload')).resolveFileUploads({
    targets: cfg.uploads ?? [], ...(cfg.quotaBytes !== undefined ? { quotaBytes: cfg.quotaBytes } : {}), ...(cfg.linkTtlSec !== undefined ? { linkTtlSec: cfg.linkTtlSec } : {}),
  });
}
async function mountFiles(app: FastifyInstance, fileCfg: import('@bizcity/platform/core/file-links-upload').FileUploadConfig): Promise<void> {
  await (await import('@bizcity/platform/core/file-links')).mountFileLinks(app as never);
  await (await import('@bizcity/platform/core/file-links-upload')).mountFileUploads(app as never, fileCfg);
}
async function mountStreams(app: FastifyInstance, o: NonNullable<CreateServerOptions['streams']>): Promise<void> {
  const { notifications = true, events = true, ...tune } = typeof o === 'object' ? o : {};
  if (notifications) await (await import('@bizcity/platform/core/events-stream')).mountNotificationStreamRoutes(app as never, tune);
  if (events) await (await import('@bizcity/platform/core/domain-event-stream')).mountDomainEventStreamRoutes(app as never, tune);
}

/**
 * Một kiểm sẵn sàng của app. `run` lỗi hoặc quá `timeoutMs` (mặc định 3000) ⇒ coi như không đạt.
 * @bizcity-role TRS
 */
export interface AppReadinessCheck {
  /** Tên dạng `<module>.<tên>` hoặc một chữ thường, duy nhất. */
  name: string;
  /** `fail` (mặc định): không đạt ⇒ readiness 503. `warn`: chỉ cảnh báo, instance DEGRADED. */
  level?: 'fail' | 'warn';
  timeoutMs?: number;
  run: () => Promise<{ ok: boolean; detail?: string }> | { ok: boolean; detail?: string };
}

/**
 * Status of a running server: instance state, start time, module versions, readiness checks, registry digest and egress mode.
 * @bizcity-role RNT TRS
 */
export interface ServerStatus {
  state: InstanceState;
  startedAt: string | null;
  modules: Record<string, string>;
  checks: Record<string, string>;
  // [2026-12-05 11:30 PM Johnny Chu - Chu Hoàng Anh] UAR-02c — digest snapshot registry của bản đã lắp (đưa vào computeLock({ registry }) để khoá).
  registry: string | null;
  // [2026-12-07 06:00 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-21 — `neutral` (OPENSILK_ENV=staging hoặc OPENSILK_EGRESS=neutral): thư, thông báo ngoài, giao peer, fetch / http(s) bị chặn trừ OPENSILK_EGRESS_ALLOW
  egress?: EgressMode;
  // [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — set while a migration is not applied: readiness is 503 and every write is refused until the migrate operation runs
  notReady?: 'UAR_SCHEMA_PENDING';
  // [2026-12-31 01:23 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-PORT — the address the server is really bound to, set by start() (PORT=0 ⇒ the port the OS picked): http://host:port, IPv6 in brackets
  url?: string;
}

/**
 * A server assembled by `createServer`: start it, read its status, run the readiness check, close it.
 * @bizcity-role RNT
 */
export interface ServerHandle {
  /** Fastify đã lắp — cho test (`inject`); không phải API ổn định. */
  readonly app: FastifyInstance;
  start(opts?: { port?: number; host?: string }): Promise<void>;
  status(): ServerStatus;
  /** Kiểm sẵn sàng ngay bây giờ (DB, migration, vai, module) — cùng dữ liệu với GET /api/v1/system/health/ready. */
  readiness(): Promise<{ ok: boolean; checks: Record<string, string> }>;
  close(): Promise<void>;
}

// [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — methods that never write; the schema hold lets them through
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const SCHEMA_RECHECK_MS = 5000;
// [2026-12-31 12:52 AM Johnny Chu - Chu Hoàng Anh] OB-L4 SCHEMA-HOLD-ALLOW — OB-L0 2026-12-31: POST routes the hold lets through, matched on the exact route (never a prefix). The auth session routes, so an admin can
//   sign in while a migration is pending, and the console's migration writes (core.migrations.draft / apply), the one path meant to clear the hold.
//   Each keeps all its own checks (sign-in, devtools:write, step-up, dev-only apply, the plan signature).
const SCHEMA_HOLD_ALLOW = new Set(['/api/v1/auth/login', '/api/v1/auth/refresh', '/api/v1/auth/logout', '/api/v1/auth/change-password',
  '/api/v1/signin/next', '/api/v1/signin/end', '/api/v1/migrations/draft', '/api/v1/migrations/apply']);

// [2026-12-31 04:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-DB-TIMEOUT — readiness time limit (L-324): over DB_READY_TIMEOUT_MS ⇒ database: fail DB_TIMEOUT; the checks still running finish in the background.
async function readyWithin(run: () => Promise<{ ok: boolean; checks: Record<string, string> }>): Promise<{ ok: boolean; checks: Record<string, string> }> {
  const [{ env: penv }, { withDbTimeout }] = await Promise.all([import('@bizcity/platform/config/env'), import('@bizcity/platform/db/timeouts')]);
  try {
    return await withDbTimeout(run(), penv.DB_READY_TIMEOUT_MS, 'readiness');
  } catch (e) {
    if ((e as { code?: string }).code !== 'BIZCITY_DB_TIMEOUT') throw e;
    return { ok: false, checks: { database: `fail: DB_TIMEOUT readiness did not finish in ${penv.DB_READY_TIMEOUT_MS} ms — the database is not answering` } };
  }
}
// [2026-12-31 02:21 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 — L-345: background readiness tick. A setTimeout chain (the next tick is armed only after the previous one settles ⇒ never two at once),
//   unref'd (never keeps the process alive), stopped by the returned function. Errors are swallowed: the probe itself maps a failure to DEGRADED via readinessEvent.
function startReadyTick(everyMs: number, probe: () => Promise<unknown>): () => void {
  if (!(everyMs > 0)) return () => {};
  let timer: NodeJS.Timeout | null = null;
  let stopped = false;
  const arm = (): void => { if (stopped) return; timer = setTimeout(() => { timer = null; probe().catch(() => {}).finally(arm); }, everyMs); timer.unref(); };
  arm();
  return () => { stopped = true; if (timer) clearTimeout(timer); timer = null; };
}
// [2026-12-31 04:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-DB-TIMEOUT — the readiness database check's label: a checkout past DB_CONNECT_TIMEOUT_MS reads as DB_TIMEOUT (L-324), anything else as its code or message
// [2026-12-31 10:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 12 gap — SQLSTATEs the core already names on requests (core/http) get the same reason code in readiness,
//   so the public 503 carries it (reasons + reason) instead of a bare 'fail': 53300 no connection slot, 53100 disk full, 57014 statement cancelled by its limit.
const DB_FAIL_REASON: Readonly<Record<string, string>> = { BIZCITY_DB_TIMEOUT: 'DB_TIMEOUT', 57014: 'DB_TIMEOUT', 53300: 'DB_TOO_MANY_CONNECTIONS', 53100: 'DB_DISK_FULL' };
function dbFailLabel(e: unknown): string {
  const code = (e as { code?: string }).code;
  const reason = code ? DB_FAIL_REASON[code] : undefined;
  return reason ? `fail: ${reason} ${code === 'BIZCITY_DB_TIMEOUT' ? '' : `(${code}) `}${(e as Error).message}` : `fail: ${code ?? (e as Error).message}`;
}
const resolveProfile = (p?: 'production' | 'dev'): 'production' | 'dev' => p ?? (process.env.NODE_ENV === 'production' ? 'production' : 'dev');

/**
 * Bước 2 (config) — chạy TRƯỚC khi nạp mã lõi đọc env lúc import. Lõi có `DATABASE_URL` mặc định (một CSDL dev cục bộ) ⇒ Runner bắt buộc khai rõ,
 * để không bao giờ chạm một CSDL ngoài ý muốn (UAR-AT-06).
 * @bizcity-role GRD RNT
 */
export function preflightConfig(source: NodeJS.ProcessEnv = process.env): void {
  const missing = ['DATABASE_URL'].filter((k) => !source[k]?.trim());
  if (missing.length) throw new UarError('UAR_CONFIG_MISSING', 'required environment variables are not set', missing,
    'Set DATABASE_URL to the database of this app. The runner never falls back to a default database.');
}

// [2026-12-10 09:15 PM Johnny Chu - Chu Hoàng Anh] L-182 — env của lõi nạp LƯỜI (không ném lúc import): mọi điểm vào kiểm cấu hình lõi ngay sau preflightConfig, sai ⇒ một mã UAR_CONFIG_MISSING nêu tên biến
async function preflightCore(): Promise<void> {
  preflightConfig();
  const { assertEnv } = await import('@bizcity/platform/config/env');
  try { assertEnv(); } catch (e) {
    if (e instanceof Error && e.name === 'EnvError') throw new UarError('UAR_CONFIG_MISSING', 'core configuration is invalid', [e.message], 'Fix the environment variables listed above.');
    throw e;
  }
}

/**
 * Lắp app trên lõi: bước 1–9 của docs/uar/20 §5 (không listen). Lỗi ⇒ UarError có mã, tài nguyên đã mở được đóng.
 * @bizcity-role RNT
 */
export async function createServer(opts: CreateServerOptions = {}): Promise<ServerHandle> {
  const profile = resolveProfile(opts.profile);
  const root = opts.root ?? process.env.OPENSILK_ROOT ?? undefined; // UAR-AT-05
  let state: InstanceState = 'CREATED';
  let startedAt: string | null = null;
  let boundUrl: string | null = null;
  const move = (ev: InstanceEvent): void => {
    const next = decideInstance(state, ev);
    if (!next) throw new UarError('UAR_STATE', `invalid transition ${state} --${ev}-->`);
    state = next;
  };

  await preflightCore();
  // [2026-12-07 06:00 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-21 — trung hoà staging: đọc cấu hình TRƯỚC khi nạp mã nào có thể gửi ra ngoài; neutral ⇒ gắn chặn fetch / http(s)
  //   ở mức tiến trình ngay (module nạp sau cũng bị chặn). Không gỡ ở close(): tiến trình staging vẫn là staging.
  //   Cấu hình sai ⇒ EgressConfigError (code UAR_EGRESS_STAGING_LIVE | UAR_EGRESS_INVALID) — không mở rộng UarCode (bề mặt API của 0.8 betas).
  const egress: EgressConfig = egressConfig();
  if (egress.mode === 'neutral') installEgressGuard();
  // [2026-12-06 03:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01c — vòng nền hợp lệ: tên duy nhất dạng <module>.<tên>, chu kỳ ≥ 100 ms, có `events: true`. Kiểm trước khi nạp lõi.
  validateLoops(opts);
  validateReadinessChecks(opts); // [2026-12-06 12:37 AM Johnny Chu - Chu Hoàng Anh] UAR-05B V1 — kiểm khai báo trước khi nạp lõi
  // Bước 2b — từ đây mới nạp lõi (env + pool tạo lúc import). Lỗi cấu hình của lõi (EnvError) ⇒ mã UAR.
  let core: Awaited<ReturnType<typeof loadCore>>;
  try { core = await loadCore(); } catch (e) {
    if (e instanceof Error && e.name === 'EnvError') throw new UarError('UAR_CONFIG_MISSING', 'core configuration is invalid', [e.message], 'Fix the environment variables listed above.');
    throw e;
  }
  const { Fastify, validatorCompiler, serializerCompiler, sql, db, closeDb, pendingMigrations, registerMigrationSources, PLATFORM_MIGRATIONS_DIR,
    registerRequestContext, registerErrorHandler,
    planModules, registerModules, moduleHealth, readRegistry, decideLoad, hashModuleDir, moduleDirEscapes } = core;

  // [2026-12-28 10:27 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027) — khai sai (tên miền, "*", dải quá rộng) ⇒ không khởi động, không đoán
  // [2026-12-31 05:06 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-SERVER-INDEX — the steps of createServer live in module-level helpers below (moved verbatim, same order); behaviour unchanged
  const proxies = trustedProxiesOf(opts, core);

  // Bước 3 — kế hoạch module (thiếu / sai bản / vòng / trùng) ⇒ dừng, không đoán.
  const mods = [...(opts.modules ?? [])];
  const plan = planModules(mods as never);
  if (plan.errors.length) throw new UarError('UAR_MODULE_PLAN', 'module plan has errors', plan.errors, 'Fix requires / versions in the listed modules.');

  // [2026-12-05 09:10 PM Johnny Chu - Chu Hoàng Anh] UAR-02a — bước 1b: so lockfile (mã module, dấu vân migration, bản lõi) trước khi chạm sổ module.
  const lockDrift: string[] = await lockDriftOf(opts, mods, profile, closeDb);

  // Bước 6 — module phải ĐÃ CÀI (sổ module_registry) và đúng băm ở production; start không cài.
  const registry = await readRegistry();
  const moduleState: Record<string, string> = {};
  const refused: string[] = [];
  for (const m of plan.order as ServerModule[]) {
    const v = moduleVerdict(m, registry, { root, production: profile === 'production', decideLoad, hashModuleDir, moduleDirEscapes });
    moduleState[m.manifest.key] = v.state;
    if (v.refused) refused.push(v.refused);
  }
  if (refused.length && profile === 'production') {
    await closeDb().catch(() => {});
    throw new UarError('UAR_MODULE_NOT_INSTALLED', 'modules are not installed, their code changed since install, or their code reaches outside the hashed folder', refused,
      'Run the module install operation (installModules) with the migration role, then start again.');
  }
  const okMods = (plan.order as ServerModule[]).filter((m) => moduleState[m.manifest.key]?.startsWith('loaded'));
  registerModules(okMods as never);
  // [2026-12-07 12:50 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-09 L-179 — module có mã nhưng không nạp ⇒ lõi coi như tắt ở mọi đơn vị: màn / menu / thực thể / tìm / snapshot không nêu nó.
  const unloadedKeys = (plan.order as ServerModule[]).map((m) => m.manifest.key).filter((k) => !okMods.some((m) => m.manifest.key === k));  // [2026-12-31 03:39 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server — kept for the server's module record below
  core.markModulesUnloaded(unloadedKeys);
  // [2026-12-31 12:44 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — what did not load, for core.module.list: planned modules refused or not installed (an uninstalled one is intent, not listed), then lock entries
  //   (`<root>/module-artifacts.lock.json`) the app did not hand over, with the app's reason when it gave one
  core.setModuleLoadReport({ notLoaded: notLoadedReport(plan.order as ServerModule[], moduleState, root, opts.skippedModules ?? []) });

  // Bước 7–8 — lắp Fastify từ mảnh lõi.
  // [2026-12-06 01:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01b — truy vết bật TRƯỚC khi tạo Fastify (undici gắn lúc initTracing); lỗi ở đây thì pool chưa mở thêm gì ngoài pool của lõi.
  for (const l of opts.loops ?? []) core.registerEventLoop(l); // trước start: startEventRuntime chụp danh sách vòng lúc khởi động
  if (opts.tracing !== false) core.initTracing();
  const service = opts.service ?? opts.lock?.app.id ?? 'app';
  const loggerOpt = loggerOptionOf(opts, core, service);
  // [2026-12-29 09:11 PM Johnny Chu - Chu Hoàng Anh] OB-L1 FSTDEP023 — tắt log yêu cầu của Fastify (lõi tự ghi 'xong yêu cầu') qua logController, không qua tuỳ chọn gốc
  //   disableRequestLogging (Fastify 5.12 cảnh báo FSTDEP023, Fastify 6 bỏ). Hành vi như cũ; Fastify không có LogController (bản cũ hơn) ⇒ quay về tuỳ chọn cũ.
  const quietRequests = quietRequestsOf(opts, Fastify);
  const app: FastifyInstance = Fastify({ logger: loggerOpt, genReqId, ...quietRequests });
  // [2026-12-31 03:39 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server — this server's own module record: its registry index and lock digest leave out modules only another server in the process loaded
  // [2027-01-01 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-393 extend-modules-off — with `extend` the app may load modules itself (open-ketoan's phân hệ: installed, never
  //   passed to createServer), so "installed but not loaded by this server" no longer makes them off there; planned-but-unloaded and loaded-only-by-another-server stay off
  core.recordServerModules(app, okMods.map((m) => m.manifest.key), unloadedKeys, installedOff(opts, registry)); // [2026-12-31 03:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-318 registry-per-server (a)
  app.addHook('onClose', async () => { core.releaseServerModules(app); });
  // [2026-12-08 11:55 PM Johnny Chu - Chu Hoàng Anh] S046-15 — lượt D1b: SDK OpenTelemetry là phụ thuộc tuỳ chọn; thiếu gói thì truy vết tắt êm — báo một dòng cảnh báo lúc khởi động (log app, hoặc cảnh báo tiến trình khi log tắt).
  const tracingOff = opts.tracing !== false ? core.tracingSdkMissing() : null;
  if (tracingOff) { if (loggerOpt) app.log.warn({ tracing: 'off' }, tracingOff); else process.emitWarning(tracingOff, 'BizcityTracing'); }
  try {
    app.setValidatorCompiler(validatorCompiler);
    app.setSerializerCompiler(serializerCompiler);
    core.registerTrustedProxies(app, proxies); // trước mọi chỗ đọc req.ip
    registerRequestContext(app);
    registerErrorHandler(app);
    // [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING (OB-L0) — a server started with a migration not applied must not take writes: the code expects tables
    //   the database does not have yet. Reads, health and OPTIONS still answer; the hold is re-checked at most every SCHEMA_RECHECK_MS, and the next
    //   readiness after `migrate` lifts it. Start never migrates.
    app.addHook('onRequest', async (req) => {
      if (!schemaHold || SAFE_METHODS.has(req.method)) return;
      if (req.method === 'POST' && SCHEMA_HOLD_ALLOW.has(req.routeOptions?.url ?? '')) return; // [2026-12-31 12:52 AM Johnny Chu - Chu Hoàng Anh] OB-L4 SCHEMA-HOLD-ALLOW
      if (Date.now() - schemaCheckedAt > SCHEMA_RECHECK_MS) await recheckSchema();
      if (schemaHold) throw core.Errors.notReady(schemaHold, { reason: 'UAR_SCHEMA_PENDING' });
    });
    await mountBeforeActions(app, opts, core, { profile, proxies });
    await mountActionsAndRoutes(app, opts, core, await serverActions(opts, core, okMods));
  } catch (e) { await app.close().catch(() => {}); await closeDb().catch(() => {}); throw e; }

  const sources = [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...(opts.migrations ?? [])];
  // [2026-12-06 02:10 AM Johnny Chu - Chu Hoàng Anh] L-169 — chẩn đoán L1 của lõi (core.trust.summary…) phải kiểm ĐÚNG nguồn migration mà app này chạy, không phải thư mục mặc định của lõi
  registerMigrationSources(sources);
  let lastChecks: Record<string, string> = {};
  // [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — null, or the sentence a refused write answers with
  let schemaHold: string | null = null;
  let schemaCheckedAt = 0;
  const holdFor = (pending: string[]): void => {
    schemaCheckedAt = Date.now();
    schemaHold = pending.length ? `UAR_SCHEMA_PENDING: ${pending.length} migration(s) not applied — writes are refused until the migrate operation runs` : null;
  };
  async function recheckSchema(): Promise<void> {
    try { holdFor(await pendingMigrations(undefined, { sources })); } catch { schemaCheckedAt = Date.now(); /* keep the hold; readiness reports the error */ }
  }
  let registryFindings: string[] = []; // UAR-AT-08 — điền ở bước 7 (sau extend)
  // [2026-12-31 04:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-DB-TIMEOUT — the time limit (DB_READY_TIMEOUT_MS, L-324) lives in readyWithin() at module level; was 11 lines inside createServer (kiem-lean-code, no behaviour change)
  // [2026-12-31 04:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 — every probe (start, /ready, server.readiness()) moves READY ⇄ DEGRADED by its result (L-329); start() no longer does it on its own
  const boundedReadiness = (): Promise<{ ok: boolean; checks: Record<string, string> }> => readyWithin(readiness).then((r) => { lastChecks = r.checks; const ev = readinessEvent(state, r.ok && !Object.values(r.checks).some((v) => v.startsWith('warn'))); if (ev) move(ev); return r; });
  async function readiness(): Promise<{ ok: boolean; checks: Record<string, string> }> {
    const checks: Record<string, string> = {};
    await dbAndRoleChecks(checks, sql, db, profile);
    // [2026-12-29 03:27 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05-F1 — the runtime role may read no table (restored database, grant not run yet) ⇒ readiness FAIL
    //   with the fix, instead of every request answering a misleading error
    if (checks.database === 'pass') checks.grants = await grantsCheck();
    if (checks.database === 'pass') checks.schema = await schemaCheck(pendingMigrations, sources, holdFor);
    // [2026-12-28 10:17 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — RLS phải ĐÓNG khi thiếu đơn vị (0039). Kiểm hành vi trên một kết nối, đơn vị + phạm vi đặt rỗng cục bộ rồi ROLLBACK:
    //   migration app định nghĩa lại bizcity_tenant_visible kiểu mở (chạy sau 0039) ⇒ readiness FAIL ở MỌI hồ sơ (lộ chéo đơn vị không phải cảnh báo).
    if (checks.database === 'pass' && checks.schema === 'pass') checks.rls = await rlsCheck();
    if (egress.mode === 'neutral') checks.egress = `pass: neutral${egress.staging ? ' (staging)' : ''} — outbound mail, notifications, peer deliveries and HTTP are blocked; allowed: ${egress.allow.join(', ') || 'none'}`;
    if (opts.lock) checks.lock = lockDrift.length ? `warn: UAR_LOCK_DRIFT ${lockDrift.join('; ')}` : 'pass';
    checks.modules = refused.length ? `warn: ${refused.join('; ')}` : 'pass';
    if (registryFindings.length) checks.registry = `warn: ${registryFindings.join('; ')}`; // UAR-AT-08 — chỉ có khoá khi có phát hiện
    const health = await moduleHealth(okMods as never);
    for (const [k, h] of Object.entries(health as Record<string, { ok: boolean; detail?: string }>)) if (!h.ok) checks[`module:${k}`] = `warn: unhealthy ${h.detail ?? ''}`.trim();
    // [2026-12-06 12:37 AM Johnny Chu - Chu Hoàng Anh] UAR-05B V1 — kiểm của app chạy song song, có hạn giờ; lỗi / quá hạn = không đạt
    await Promise.all((opts.readinessChecks ?? []).map(async (c) => { checks[`app:${c.name}`] = await appCheck(c); }));
    lastChecks = checks;
    return { ok: Object.values(checks).every((v) => !v.startsWith('fail')), checks };
  }

  // Health lõi (TE0-7): liveness không chạm CSDL; readiness công khai chỉ trả mã + đạt / không.
  // [2026-12-09 07:46 PM Johnny Chu - Chu Hoàng Anh] S045-13 H1/H2 — khuôn BIZCITY-API-v1: thành công { ok: true, data: { status, state, time, kernel, …healthInfo } };
  //   chưa sẵn sàng 503 { ok: false, error: { code: 'NOT_READY', message, requestId, details: { state, checks } } } qua bộ xử lý lỗi của lõi.
  const info = () => opts.healthInfo?.() ?? {};
  app.get('/api/v1/system/health', { config: { public: true } }, async () => core.ok({ status: 'up', state, time: new Date().toISOString(), kernel: core.BUILD_VERSION.kernel, ...info() }));
  app.get('/api/v1/system/health/ready', { config: { public: true } }, async () => {
    if (!acceptsTraffic(state)) throw core.Errors.notReady(`instance is not accepting traffic (${state})`, { state });
    const r = await boundedReadiness();
    const checks = Object.fromEntries(Object.entries(r.checks).map(([k, v]) => [k, v.split(':')[0]]));
    // [2026-12-31 03:00 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-REASONS — a check that is not pass carries its reason code(s) under reasons (additive): a "warn" alone left the next
    //   diagnosis to a guess (J01 --local: role warn). The code is the first word of each issue (after "warn:" / "fail:" or "; "). Codes only (UAR_ROLE_PRIVILEGED …), never the message text: the route is public and the text names roles / tables.
    const withReasons = readyReasons(r.checks);
    // [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — the reason code travels with the 503, so a caller does not have to read the checks
    // [2026-12-31 04:09 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 — a readiness that ran out of time carries reason DB_TIMEOUT (L-324)
    if (!r.ok) throw core.Errors.notReady(`not ready: ${Object.entries(checks).filter(([, v]) => v === 'fail').map(([k]) => k).join(', ')}`, { state, checks, ...withReasons, ...notReadyReason(schemaHold, r.checks) });
    return core.ok({ status: 'ready', state, time: new Date().toISOString(), checks, ...withReasons, ...info() });
  });

  if (opts.extend) {
    try { await opts.extend(app); } catch (e) { await app.close().catch(() => {}); await closeDb().catch(() => {}); throw e; }
  }

  // [2026-12-05 11:30 PM Johnny Chu - Chu Hoàng Anh] UAR-02c — sau extend: chụp registry; lock có `registry` mà lệch ⇒ production dừng, dev cảnh báo.
  // [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server — the lock digest and the findings cover the actions mounted on THIS server, not every createServer in the process
  const served = await checkServedRegistry(app, opts, core, { production: profile === 'production', lockDrift, loggerOpt });
  const registryDigest = served.digest;
  registryFindings = served.findings;

  let closed = false;
  let stopEvents: (() => Promise<void>) | null = null;
  let stopTick: () => void = () => {}; // [2026-12-31 02:21 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 — L-345: background readiness tick, stopped first in close()
  const handle: ServerHandle = {
    app,
    async start({ port = Number(process.env.PORT ?? 4100), host = process.env.HOST ?? '127.0.0.1' } = {}) {
      move('start');
      try {
        await app.listen({ port, host });
        if (opts.events) stopEvents = core.startEventRuntime(app.log as never);
      } catch (e) { await stopEvents?.().catch(() => {}); stopEvents = null; move('start_failed'); throw e; }
      startedAt = new Date().toISOString();
      // [2026-12-31 01:23 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-PORT — read the bound address back from the socket, not from the options (port 0 asks the OS for a free port)
      boundUrl = boundUrlOf(app);
      move('started');
      await boundedReadiness(); // [2026-12-31 04:56 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 8 — sets READY / DEGRADED itself (readinessEvent)
      // [2026-12-31 02:21 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 — L-345: READY_TICK_MS (default 30000, 0 = off) keeps state() following the database with no outside probe
      if (!closed) stopTick = startReadyTick((await import('@bizcity/platform/config/env')).env.READY_TICK_MS, () => (closed ? Promise.resolve() : boundedReadiness()));
      // [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — say it once at start; the app's own "READY <state>" line follows
      if (schemaHold) warnSchemaHold(app, loggerOpt, schemaHold);
    },
    status: () => ({ state, startedAt, modules: { ...moduleState }, checks: { ...lastChecks }, registry: registryDigest, egress: egress.mode, ...(schemaHold ? { notReady: 'UAR_SCHEMA_PENDING' as const } : {}), ...(boundUrl ? { url: boundUrl } : {}) }),
    // [2026-12-31 04:43 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-DB-TIMEOUT — server.readiness() stays the bounded one (DB_READY_TIMEOUT_MS, L-324)
    readiness: boundedReadiness,
    async close() {
      if (closed) return;
      closed = true;
      stopTick(); // [2026-12-31 02:21 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 11 — L-345: no readiness tick after close
      if (state === 'READY' || state === 'DEGRADED') move('drain');
      // [2026-12-06 01:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01b — thứ tự đóng (rút từ open-ketoan main.ts): thôi nhận việc ⇒ dừng sự kiện và chờ việc đang chạy ⇒ đóng HTTP ⇒ gửi nốt span ⇒ đóng pool.
      await stopEvents?.().catch(() => {}); stopEvents = null;
      await app.close();
      if (opts.tracing !== false) await core.shutdownTracing();
      await closeDb().catch(() => {});
      if (state === 'DRAINING' || state === 'START_FAILED') move('stopped');
      else state = 'STOPPED';
    },
  };
  return handle;
}

// [2026-12-31 05:06 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-SERVER-INDEX — the steps createServer used to hold inline (kiem-lean-code: createServer / readiness / start / migrate over their ledger lines).
//   Each body is moved verbatim; the order of side effects (imports, closeDb, throws, warnings) is the same as before.
type Core = Awaited<ReturnType<typeof loadCore>>;
type Registry = Awaited<ReturnType<Core['readRegistry']>>;
// [2027-01-01 02:46 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-393 extend-modules-off — installed modules that count as off for this server when it did not load them
const installedOff = (opts: { extend?: unknown }, registry: Registry | undefined): string[] => (opts.extend || !registry ? [] : [...registry.keys()]);
type Checks = Record<string, string>;
type NotLoaded = { key: string; source: 'static' | 'artifact'; version?: string; sha256?: string; reason: string };
interface ModuleCtx { root?: string; production: boolean; decideLoad: Core['decideLoad']; hashModuleDir: Core['hashModuleDir']; moduleDirEscapes: Core['moduleDirEscapes'] }

// [2026-12-28 10:27 PM Johnny Chu - Chu Hoàng Anh] AUTH-GRACE (ADR-0027) — khai sai (tên miền, "*", dải quá rộng) ⇒ không khởi động, không đoán
function trustedProxiesOf(opts: CreateServerOptions, core: Core): ReturnType<Core['parseTrustedProxies']> {
  const env = process.env.BIZCITY_TRUSTED_PROXIES?.trim();
  const rate = typeof opts.rateLimit === 'object' ? opts.rateLimit.trustedProxies : undefined; // một danh sách cho cả req.ip lẫn giới hạn tốc độ (OB15-R2)
  try { return core.parseTrustedProxies(opts.trustedProxies ?? rate ?? (env ? env.split(',') : [])); } catch (e) {
    throw new UarError('UAR_CONFIG_MISSING', 'trusted proxies are invalid', [(e as Error).message], 'List the IP address or IPv4 CIDR range of each reverse proxy in trustedProxies / BIZCITY_TRUSTED_PROXIES, or leave it empty.');
  }
}

// [2026-12-05 09:10 PM Johnny Chu - Chu Hoàng Anh] UAR-02a — bước 1b: so lockfile (mã module, dấu vân migration, bản lõi) trước khi chạm sổ module.
async function lockDriftOf(opts: CreateServerOptions, mods: ServerModule[], profile: 'production' | 'dev', closeDb: Core['closeDb']): Promise<string[]> {
  if (!opts.lock) return [];
  const actual = await computeLock({ app: opts.lock.app, modules: mods as never, migrations: opts.migrations, ...(opts.distribution !== undefined ? { distribution: opts.distribution } : {}) });
  const lockDrift = verifyLock(opts.lock, actual);
  if (lockDrift.length && profile === 'production') {
    await closeDb().catch(() => {});
    throw new UarError('UAR_LOCK_DRIFT', 'the running code does not match bizcity.lock.json', lockDrift, 'Rebuild the lock (computeLock) from reviewed sources, or deploy the artifact that matches the lock.');
  }
  return lockDrift;
}

// Bước 6 — one module: installed and active in the registry, its code inside the hashed folder (and the artifact root), its hash as installed.
function moduleVerdict(m: ServerModule, registry: Registry, ctx: ModuleCtx): { state: string; refused?: string } {
  const key = m.manifest.key;
  if (!registry?.get(key)) return { state: 'not installed', refused: `${key}: not installed` };
  // [2026-12-07 03:20 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-15 Q-UAR-7 — module đã GỠ (status 'disabled', uninstallModules) là ý định của bản cài: không nạp, không phải lỗi
  //   ⇒ production vẫn khởi động. Trước đây trạng thái chỉ được xét khi module khai `dir` (decideLoad); module không `dir` nạp dù đã tắt ở sổ.
  const st = registry.get(key)!.status;
  if (st === 'disabled') return { state: 'uninstalled' };
  if (st !== 'active') return { state: `refused: status ${st}`, refused: `${key}: status ${st}` };
  const escWhy = moduleEscape(m, ctx);
  if (escWhy && ctx.production) return { state: `refused: ${escWhy}`, refused: `${key}: ${escWhy}` };
  if (m.dir) return dirVerdict(m, registry, escWhy, ctx);
  return { state: escWhy ? `loaded (warning: ${escWhy})` : 'loaded' };
}
// [2026-12-07 09:40 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-05 L-181 — mã module phải nằm trọn trong phần được băm (và trong gốc artifact nếu khai): symlink thoát / thư mục ngoài gốc
//   ⇒ production từ chối module đó (băm + lock không phủ phần mã ấy), dev nạp kèm cảnh báo.
// [2026-12-26 10:35 PM Johnny Chu - Chu Hoàng Anh] LANES 142 — mọi thư mục migration khai đều phải nằm trong gốc (không chỉ thư mục đầu).
function moduleEscape(m: ServerModule, ctx: ModuleCtx): string | null {
  const { root, moduleDirEscapes } = ctx;
  const migDirs = (Array.isArray(m.migrations) ? m.migrations : m.migrations === undefined ? [] : [m.migrations]).map((x: URL | string) => (typeof x === 'string' ? x : fileURLToPath(x)));
  const esc = [...(m.dir ? moduleDirEscapes(m.dir, root) : []), ...migDirs.flatMap((d: string) => (existsSync(d) ? moduleDirEscapes(d, root) : []))];
  return esc.length ? `UAR_MODULE_ESCAPE ${esc.join('; ')}` : null;
}
function dirVerdict(m: ServerModule, registry: Registry, escWhy: string | null, ctx: ModuleCtx): { state: string; refused?: string } {
  const key = m.manifest.key;
  const d = ctx.decideLoad(key, ctx.hashModuleDir(m.dir!), registry, ctx.production);
  const warn = [d.warning, escWhy].filter(Boolean).join('; ');
  if (!d.load) return { state: `refused: ${d.warning ?? d.result}`, refused: `${key}: ${d.warning ?? d.result}` };
  return { state: warn ? `loaded (warning: ${warn})` : 'loaded' };
}

// [2026-12-31 12:44 AM Johnny Chu - Chu Hoàng Anh] OB-L4 G1 — what did not load, for core.module.list: planned modules refused or not installed (an uninstalled one is intent, not listed), then lock entries
//   (`<root>/module-artifacts.lock.json`) the app did not hand over, with the app's reason when it gave one
function notLoadedReport(order: ServerModule[], moduleState: Record<string, string>, root: string | undefined, skipped: readonly { key: string; reason: string }[]): NotLoaded[] {
  const skippedWhy = new Map(skipped.map((x) => [x.key, x.reason]));
  const notLoaded = plannedNotLoaded(order, moduleState);
  const seen = new Set(order.map((m) => m.manifest.key));
  notLoaded.push(...lockedNotLoaded(root, seen, skippedWhy));
  for (const [key, reason] of skippedWhy) if (!seen.has(key)) { seen.add(key); notLoaded.push({ key, source: 'artifact', reason }); }
  return notLoaded;
}
function plannedNotLoaded(order: ServerModule[], moduleState: Record<string, string>): NotLoaded[] {
  const shaOf = (m: ServerModule): string | undefined => { const a = (m as { artifact?: { sha256?: unknown } }).artifact; return typeof a?.sha256 === 'string' ? a.sha256 : undefined; };
  const notLoaded: NotLoaded[] = [];
  for (const m of order) {
    const key = m.manifest.key; const state = moduleState[key] ?? '';
    if (state.startsWith('loaded') || state === 'uninstalled') continue;
    const sha = shaOf(m);
    notLoaded.push({ key, source: sha ? 'artifact' : 'static', version: m.manifest.version, ...(sha ? { sha256: sha } : {}), reason: state });
  }
  return notLoaded;
}
function lockedNotLoaded(root: string | undefined, seen: Set<string>, skippedWhy: Map<string, string>): NotLoaded[] {
  const out: NotLoaded[] = [];
  for (const e of readArtifactLock(root)) {
    if (typeof e?.key !== 'string' || seen.has(e.key)) continue;
    seen.add(e.key);
    out.push({ key: e.key, source: 'artifact', ...(typeof e.version === 'string' ? { version: e.version } : {}), ...(typeof e.sha256 === 'string' ? { sha256: e.sha256 } : {}),
      reason: skippedWhy.get(e.key) ?? 'listed in module-artifacts.lock.json but not passed to createServer' });
  }
  return out;
}
function readArtifactLock(root: string | undefined): { key?: unknown; version?: unknown; sha256?: unknown }[] {
  let lock: { modules?: { key?: unknown; version?: unknown; sha256?: unknown }[] } = {};
  const lockFile = root ? path.join(root, 'module-artifacts.lock.json') : undefined;
  if (lockFile && existsSync(lockFile)) { try { lock = JSON.parse(readFileSync(lockFile, 'utf8')); } catch { lock = {}; } }
  return Array.isArray(lock.modules) ? lock.modules : [];
}

function loggerOptionOf(opts: CreateServerOptions, core: Core, service: string): boolean | object {
  if (opts.logger !== true) return opts.logger ?? false;
  const lo = core.loggerOptions({ service, level: process.env.LOG_LEVEL ?? 'info', dir: process.env.LOG_DIR });
  return opts.version && 'base' in lo && lo.base ? { ...lo, base: { ...lo.base, version: opts.version } } : lo;
}
function quietRequestsOf(opts: CreateServerOptions, Fastify: Core['Fastify']): Record<string, unknown> {
  const LogCtl = (Fastify as unknown as { LogController?: new (o: { disableRequestLogging: boolean }) => unknown }).LogController;
  return opts.observability === false ? {} : LogCtl ? { logController: new LogCtl({ disableRequestLogging: true }) as never } : { disableRequestLogging: true };
}

// Bước 7–8 (first half): observability, rate limit, auth, the console's migration binding — before the actions are built.
async function mountBeforeActions(app: FastifyInstance, opts: CreateServerOptions, core: Core, { profile, proxies }: { profile: 'production' | 'dev'; proxies: ReturnType<Core['parseTrustedProxies']> }): Promise<void> {
  if (opts.observability !== false) registerObservability(app, core as never, { metricsRoute: typeof opts.observability === 'object' ? opts.observability.metricsRoute : undefined });
  // [2026-12-28 08:30 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB15-R2 — gắn TRƯỚC authPlugin: kiểm IP của khách chạy trước xác thực, kiểm người gọi / đơn vị chạy sau
  if (opts.rateLimit) (await import('@bizcity/platform/core/rate-limit')).registerRateLimit(app, { ...(opts.rateLimit === true ? {} : opts.rateLimit), trustedProxies: proxies });
  await app.register(core.authPlugin);
  // [2026-12-21 10:17 PM Johnny Chu - Chu Hoàng Anh] BA-1 (ADR-0024) — an app that already mounts one of the workspace's actions itself keeps its own (core.task.escalate existed before the workspace)
  // [2026-12-30 06:52 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — bind THIS server's profile / migrations / collectionsDir before the console migration actions are mounted
  if (opts.console) await bindConsoleMigrations(app, opts, profile);
}
async function bindConsoleMigrations(app: FastifyInstance, opts: CreateServerOptions, profile: 'production' | 'dev'): Promise<void> {
  (await import('@bizcity/platform/core/migration-console')).bindMigrationConsole(app as never,
    { profile, sources: opts.migrations ?? [], ...(profile === 'dev' && opts.collectionsDir ? { collectionsDir: opts.collectionsDir } : {}) },
    { pendingMigrationReview, draftEntityMigration, renderMigrationDraft, migrate });
}

// [2026-12-31 07:24 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-343 — helpers named *ActionList (not *Actions): tools/kiem-action-mot-lan follows them and checks their bodies
// The actions this server mounts, in the order they always had: core meta, module / repair / inspector, then the opt-in sets, then the app's and the modules' own.
async function serverActions(opts: CreateServerOptions, core: Core, okMods: ServerModule[]): Promise<unknown[]> {
  const own = new Set([...(opts.actions ?? []), ...okMods.flatMap((m) => m.actions ?? [])].map((a) => (a as { id: string }).id));
  return [...baseActionList(opts, core), ...await signInActionList(opts, own), ...await consoleActionList(opts, own), ...await serviceActionList(opts, own),
    ...(opts.actions ?? []), ...okMods.flatMap((m) => m.actions ?? [])];
}
function baseActionList(opts: CreateServerOptions, core: Core): unknown[] {
  return [core.aboutMetaAction, core.screensMetaAction, core.menuMetaAction, core.entitiesMetaAction, core.registryMetaAction, ...(opts.moduleActions === false ? [] : core.MODULE_ACTIONS), ...(opts.repairActions === false ? [] : core.REPAIR_ACTIONS),
    ...(opts.inspectorActions === false ? [] : core.INSPECTOR_ACTIONS.filter((a: { effect: string }) => a.effect === 'read'))];
}
const userAdminOn = (opts: CreateServerOptions): boolean => opts.auth === true && opts.userAdmin !== false; // [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles
async function signInActionList(opts: CreateServerOptions, own: Set<string>): Promise<unknown[]> {
  return [
    ...(opts.workspace ? (await import('@bizcity/platform/entity/workspace')).WORKSPACE_ACTIONS.filter((a) => !own.has(a.id)) : []),
    // [2026-12-28 06:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-04a — AUTH_ACTIONS trước action của app (app gắn cùng mã thì giữ bản của app)
    ...(opts.auth === true ? (await import('@bizcity/platform/core/auth-actions')).AUTH_ACTIONS.filter((a) => !own.has(a.id)) : []),
    // [2026-12-30 07:49 PM Johnny Chu - Chu Hoàng Anh] OB-L1 J04 API keys — key management with sign-in (opt out: apiKeys: false); an app that mounts its own copy keeps it
    ...(opts.auth === true && opts.apiKeys !== false ? (await import('@bizcity/platform/core/api-key-actions')).API_KEY_ACTIONS.filter((a) => !own.has(a.id)) : []),
    // [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — users + roles with sign-in (opt out: userAdmin: false); an app that mounts its own copy keeps it
    ...(userAdminOn(opts) ? (await import('@bizcity/platform/core/users-admin-actions')).USER_ADMIN_ACTIONS.filter((a) => !own.has(a.id)) : []),
    ...(userAdminOn(opts) ? (await import('@bizcity/platform/core/role-actions')).ROLE_ACTIONS.filter((a) => !own.has(a.id)) : []),
  ];
}
async function consoleActionList(opts: CreateServerOptions, own: Set<string>): Promise<unknown[]> {
  if (!opts.console) return [];
  return [
    // [2026-12-29 02:30 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2b — console on ⇒ the three READ role actions of the core (list, matrix, effective; users:write, admin
    //   only) for the o5 per-role column. Never a role write action from this path; an app action with the same id wins
    // [2026-12-31 12:41 AM Johnny Chu - Chu Hoàng Anh] OB-L1 J05 users-roles — the console subset only when the full role set is not mounted (one copy of each action)
    ...(!userAdminOn(opts) ? (await import('@bizcity/platform/core/role-actions')).ROLE_ACTIONS.filter((a) => ((CONSOLE_ROLE_READS.has(a.id) && a.effect === 'read') || CONSOLE_ROLE_EDIT.has(a.id)) && !own.has(a.id)) : []),
    // [2026-12-30 05:48 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 G7–G10 — console on ⇒ plan / draft / apply of the collection screen (m1…m5); same functions as `bizcity migrate`; apply + file writes only in the dev profile (Q1, Q2)
    // [2026-12-30 06:52 PM Johnny Chu - Chu Hoàng Anh] OB-L1 LF-09 one-registry — one set of actions per process; this server's options are bound per request (bindMigrationConsole above)
    ...(await import('@bizcity/platform/core/migration-console')).MIGRATION_CONSOLE_ACTIONS.filter((a) => !own.has(a.id)),
    // [2026-12-30 06:43 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G5 — console on ⇒ the core's READ event inspection set (core.events.dead, core.events.recent; reports:read, no MCP / assistant),
    //   mounted on purpose (OB-L3 #1242 / #1243); EVENTS_ACTIONS (status / replay) stays the app's choice; an app action with the same id wins
    ...(await import('@bizcity/platform/core/events-actions')).EVENTS_READ_ACTIONS.filter((a) => !own.has(a.id)),
  ];
}
async function serviceActionList(opts: CreateServerOptions, own: Set<string>): Promise<unknown[]> {
  return [
    // [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 slice B — files / notifications on ⇒ the core's existing actions; an app action with the same id wins
    ...(opts.files ? (await import('@bizcity/platform/core/file-links')).FILE_ACTIONS.filter((a) => !own.has(a.id)) : []),
    // [2026-12-30 12:47 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 — files on ⇒ also the two READ actions core.files.targets / core.files.list (console p1; OB-L0 2026-12-30)
    ...(opts.files ? (await import('@bizcity/platform/core/file-links-upload')).FILE_LIST_ACTIONS.filter((a) => !own.has(a.id)) : []),
    ...(opts.notifications ? await notificationActions(own) : []),
  ];
}

// Bước 7–8 (second half): the file list binding, the auth cleanup schedule, the actions, then the routes outside defineAction.
async function mountActionsAndRoutes(app: FastifyInstance, opts: CreateServerOptions, core: Core, actions: unknown[]): Promise<void> {
  // [2026-12-30 01:03 AM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R3 G4 review OB-L3 — (1) the file targets + default quota of THIS server, bound before the actions (core.files.targets / core.files.list read them per request)
  // [2026-12-30 01:15 AM Johnny Chu - Chu Hoàng Anh] OB-L4 FILES-ONE-CONFIG — resolved once here, then the same value goes to bindFileList (now) and mountFileUploads (below)
  const fileCfg = opts.files ? await fileConfigOf(opts.files) : null;
  if (fileCfg) (await import('@bizcity/platform/core/file-links-upload')).bindFileList(app as never, fileCfg);
  // [2026-12-30 05:41 PM Johnny Chu - Chu Hoàng Anh] OB-L3 AUTH-CLEANUP-REG (owner 2026-12-30) — auth on ⇒ register the core session cleanup (core.auth-cleanup) so expired sessions
  //   are pruned and "Run now" queues without the app calling registerJobs(AUTH_JOBS) (L-294). Same object already registered ⇒ no-op; an app subscriber with the same id wins
  if (opts.auth === true) await registerAuthCleanup();
  core.mountActions(app, actions as never);
  // [2026-12-29 03:18 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LF-10 slice B — routes outside defineAction (binary body, SSE); off ⇒ nothing mounted
  if (fileCfg) await mountFiles(app, fileCfg);
  if (opts.streams) await mountStreams(app, opts.streams);
  // [2026-12-28 06:00 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-01b — gắn SAU mountActions: tài liệu sinh từ registry đã đủ action của lõi + app
  if (opts.openapi === true) (await import('@bizcity/platform/core/openapi')).mountOpenApi(app as never);
  // [2026-12-28 10:51 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 — console off ⇒ no route under /console/ at all
  // [2026-12-28 11:37 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OB08-R2 Q3 — the console pass is signed with a key derived from JWT_SECRET (admin-only console, hidden for others)
  if (opts.console) (await import('./console.js')).mountConsole(app, opts.console === true ? {} : opts.console, (await import('@bizcity/platform/config/env')).env.JWT_SECRET);
}

// Readiness: database + runtime role (privileged / DDL rights), grants, schema, RLS, the app's own checks.
async function dbAndRoleChecks(checks: Checks, sql: Core['sql'], db: Core['db'], profile: 'production' | 'dev'): Promise<void> {
  try {
    const r = (await sql<{ rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; role: string }>`SELECT r.rolsuper, r.rolbypassrls, r.rolcreaterole, current_user AS role
      FROM pg_roles r WHERE r.rolname = current_user`.execute(db)).rows[0];
    checks.database = 'pass';
    const priv = privilegesOf(r);
    checks.role = privilegedLabel(r, priv, profile);
    // [2026-12-06 05:10 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-17 — vai runtime còn quyền DDL (chủ bảng / CREATE trên schema / CREATEDB) hoặc vai ĐĂNG NHẬP đặc quyền
    //   (SET ROLE xuống vẫn RESET ROLE lên lại được) trước đây không bị báo. Chỉ cảnh báo (mặc định cho phép, báo khi sai) — app cũ chạy bằng chủ bảng không bị chặn deploy.
    if (r && !priv?.length) {
      const issues = await roleRightsIssues(sql, db, r.role, profile);
      if (issues.length) checks.role = `warn: ${issues.join('; ')}`;
    }
  // [2026-12-31 04:41 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-DB-TIMEOUT — label from dbFailLabel() (checkout past DB_CONNECT_TIMEOUT_MS ⇒ DB_TIMEOUT, L-324); was an inline ternary
  } catch (e) { checks.database = dbFailLabel(e); }
}
type RoleRow = { rolsuper: boolean; rolbypassrls: boolean; rolcreaterole: boolean; role: string } | undefined;
function privilegesOf(r: RoleRow): (string | false)[] | undefined {
  return r && [r.rolsuper && 'superuser', r.rolbypassrls && 'bypassrls', r.rolcreaterole && 'createrole'].filter(Boolean);
}
function privilegedLabel(r: RoleRow, priv: (string | false)[] | undefined, profile: 'production' | 'dev'): string {
  return !priv?.length ? 'pass' : `${profile === 'production' ? 'fail' : 'warn'}: UAR_ROLE_PRIVILEGED role ${r!.role} is ${priv.join(', ')} — set DB_SET_ROLE to a non-privileged role`;
}
async function roleRightsIssues(sql: Core['sql'], db: Core['db'], role: string, profile: 'production' | 'dev'): Promise<unknown[]> {
  const d = (await sql<{ owns: string | null; creates: string | null; createdb: boolean; sess: string; sess_priv: boolean }>`SELECT
      (SELECT n.nspname || '.' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE c.relkind IN ('r', 'p', 'v', 'm', 'S') AND left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
          AND pg_has_role(current_user, c.relowner, 'USAGE') ORDER BY 1 LIMIT 1) AS owns,
      (SELECT n.nspname FROM pg_namespace n WHERE left(n.nspname, 3) <> 'pg_' AND n.nspname <> 'information_schema'
          AND has_schema_privilege(current_user, n.oid, 'CREATE') ORDER BY 1 LIMIT 1) AS creates,
      (SELECT rolcreatedb FROM pg_roles WHERE rolname = current_user) AS createdb,
      session_user AS sess,
      (SELECT rolsuper OR rolbypassrls OR rolcreaterole FROM pg_roles WHERE rolname = session_user) AS sess_priv`.execute(db)).rows[0];
  const ddlRights = d ? [d.owns && `owns ${d.owns}`, d.creates && `CREATE on schema ${d.creates}`, d.createdb && 'CREATEDB'].filter(Boolean) : [];
  return [
    ddlRights.length > 0 && `UAR_ROLE_DDL role ${role} can change the schema (${ddlRights.join(', ')}) — run migrations with a separate owner role and grant the runtime role DML only`,
    // vai đăng nhập: chỉ production — test / CI cố ý đăng nhập quản trị rồi DB_SET_ROLE xuống (freshDb của @bizcity/testing)
    profile === 'production' && d && d.sess !== role && d.sess_priv && `UAR_ROLE_PRIVILEGED login role ${d.sess} is privileged — RESET ROLE leaves ${role}; log in as a non-privileged role`,
  ].filter(Boolean);
}
async function grantsCheck(): Promise<string> {
  const g = await import('@bizcity/platform/db/runtime-grants');
  const s = await g.runtimeGrantState();
  return !s ? 'warn: could not read the runtime role\'s grants'
    : s.tables > 0 && s.readable === 0 ? `fail: RUNTIME_ROLE_NO_GRANTS ${g.RUNTIME_ROLE_NO_GRANTS_REMEDY}` : 'pass';
}
async function schemaCheck(pendingMigrations: Core['pendingMigrations'], sources: readonly { name: string; dir: string }[], holdFor: (pending: string[]) => void): Promise<string> {
  try {
    const pending = await pendingMigrations(undefined, { sources: sources as never });
    holdFor(pending); // [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING
    return pending.length ? `fail: UAR_SCHEMA_PENDING ${pending.length} migration(s) not applied (${pending.slice(0, 3).join(', ')}${pending.length > 3 ? ', …' : ''}) — run the migrate operation` : 'pass';
  } catch (e) { return `fail: ${(e as { code?: string }).code ?? (e as Error).message}`; }
}
async function rlsCheck(): Promise<string> {
  try {
    const { checkRlsFailClosed } = await import('@bizcity/platform/core/security/rls-guard');
    const { pool } = await import('@bizcity/platform/db/client');
    const c = await pool.connect(); // kết nối của pool lõi (DB_SET_ROLE như runtime); kiểm tự đặt đơn vị rỗng cục bộ rồi ROLLBACK
    let g: { ok: boolean; detail: string; hint?: string };
    try { g = await checkRlsFailClosed(c); } finally { c.release(); }
    return g.ok ? 'pass' : `fail: ${g.detail} — ${g.hint}`;
  } catch (e) { return `fail: ${(e as { code?: string }).code ?? (e as Error).message}`; }
}
// [2026-12-06 12:37 AM Johnny Chu - Chu Hoàng Anh] UAR-05B V1 — kiểm của app chạy song song, có hạn giờ; lỗi / quá hạn = không đạt
async function appCheck(c: AppReadinessCheck): Promise<string> {
  let t: NodeJS.Timeout | undefined;
  let r: { ok: boolean; detail?: string };
  try {
    r = await Promise.race([
      Promise.resolve(c.run()),
      new Promise<never>((_, rej) => { t = setTimeout(() => rej(new Error(`timeout ${c.timeoutMs ?? 3000} ms`)), c.timeoutMs ?? 3000); }),
    ]);
  } catch (e) { r = { ok: false, detail: e instanceof Error ? e.message : String(e) }; } finally { if (t) clearTimeout(t); }
  return r.ok ? 'pass' : `${c.level ?? 'fail'}: ${r.detail ?? 'not ready'}`.trim();
}

// [2026-12-31 03:00 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-REASONS — a check that is not pass carries its reason code(s) under reasons (additive). Codes only, never the message text (public route).
function readyReasons(checks: Checks) {
  const reasons = Object.fromEntries(Object.entries(checks).filter(([, v]) => !v.startsWith('pass'))
    .map(([k, v]) => [k, [...new Set([...v.matchAll(/(?:^(?:warn|fail):\s*|;\s*)([A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+)\b/g)].map((m) => m[1]))]] as const).filter(([, c]) => c.length));
  return Object.keys(reasons).length ? { reasons } : {};
}
// [2026-12-31 04:09 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 — the reason of a 503: a pending schema, then a readiness that ran out of time (L-324); the later key wins as before
// [2026-12-31 10:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 12 gap — any database reason of dbFailLabel, not only DB_TIMEOUT
function notReadyReason(schemaHold: string | null, checks: Checks): { reason?: string } {
  const db = /^fail: (DB_[A-Z_]+)\b/.exec(checks.database ?? '')?.[1];
  return { ...(schemaHold ? { reason: 'UAR_SCHEMA_PENDING' } : {}), ...(db ? { reason: db } : {}) };
}

// [2026-12-05 11:30 PM Johnny Chu - Chu Hoàng Anh] UAR-02c / UAR-AT-08 / AUTHZ-A5 — after extend: the registry digest of THIS server, its lock check, unguarded routes and key collisions.
async function checkServedRegistry(app: FastifyInstance, opts: CreateServerOptions, core: Core, ctx: { production: boolean; lockDrift: string[]; loggerOpt: boolean | object }): Promise<{ digest: string; findings: string[] }> {
  // [2026-12-31 03:24 AM Johnny Chu - Chu Hoàng Anh] OB-L1 L-316 registry-per-server — the lock digest and the findings cover the actions mounted on THIS server, not every createServer in the process
  const servedActions = core.mountedActions(app);
  const scope = () => ({ ...(servedActions ? { actions: servedActions } : {}), server: app });
  const digest = core.registrySnapshot(scope()).digest;
  await lockRegistryDrift(app, opts, core, { ...ctx, digest });
  // [2026-12-06 08:15 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-08 L-176 — bước 7 (docs/uar/20 §6): trùng khoá registry. Thay không khai `replaces` ⇒ UAR_REGISTRY_COLLISION: production dừng, dev cảnh báo ở readiness.
  const findings = await withoutUnguarded(app, core, core.checkRegistry(scope()), { refuse: opts.unguardedRoutes === 'refuse', loggerOpt: ctx.loggerOpt });
  const collisions = findings.filter((f) => f.startsWith('UAR_REGISTRY_COLLISION'));
  if (collisions.length && ctx.production) {
    await app.close().catch(() => {}); await core.closeDb().catch(() => {});
    throw new UarError('UAR_REGISTRY_COLLISION', 'two providers claim the same registry key', collisions,
      'Remove one of them, or declare { replaces: "<reason>" } on the one that replaces the other on purpose.');
  }
  return { digest, findings };
}
async function lockRegistryDrift(app: FastifyInstance, opts: CreateServerOptions, core: Core, ctx: { production: boolean; lockDrift: string[]; digest: string }): Promise<void> {
  const { digest } = ctx;
  if (!opts.lock?.registry || opts.lock.registry === digest) return;
  const d = `registry ${opts.lock.registry.slice(0, 19)}… locked, ${digest.slice(0, 19)}… running (actions / entities / permissions changed)`;
  if (ctx.production) {
    await app.close().catch(() => {}); await core.closeDb().catch(() => {});
    throw new UarError('UAR_LOCK_DRIFT', 'the running code does not match bizcity.lock.json', [d], 'Rebuild the lock with computeLock({ registry: server.status().registry }) from reviewed sources.');
  }
  ctx.lockDrift.push(d);
}
// [2026-12-29 10:36 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A5 — không đưa vào readiness: nâng cấp không được làm máy chủ thành DEGRADED, và trang đó công khai. Chi tiết ở log khởi động và core.meta.registry
async function withoutUnguarded(app: FastifyInstance, core: Core, findings: string[], { refuse, loggerOpt }: { refuse: boolean; loggerOpt: boolean | object }): Promise<string[]> {
  const unguarded = findings.filter((f) => /^UAR_(ROUTE|SCREEN)_UNGUARDED /.test(f));
  if (!unguarded.length) return findings;
  if (refuse) {
    await app.close().catch(() => {}); await core.closeDb().catch(() => {});
    // The code is not in the `UarCode` union yet: widening a public type is a breaking change for the API gate, so it joins the union at the next minor.
    throw new UarError('UAR_ROUTE_UNGUARDED' as UarCode, 'routes or screens without a permission', unguarded, "Declare the permission at the source line shown, or set unguardedRoutes: 'warn' while you fix them.");
  }
  for (const f of unguarded) if (loggerOpt) app.log.warn({ registry: f.split(' ')[0] }, f); else process.emitWarning(f, 'BizcityRegistry');
  return findings.filter((f) => !unguarded.includes(f));
}

// [2026-12-31 01:23 AM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-PORT — read the bound address back from the socket, not from the options (port 0 asks the OS for a free port)
function boundUrlOf(app: FastifyInstance): string | null {
  const a = app.server.address();
  return a && typeof a === 'object' ? `http://${a.family === 'IPv6' || a.family === (6 as never) ? `[${a.address}]` : a.address}:${a.port}` : null;
}
// [2026-12-30 11:50 PM Johnny Chu - Chu Hoàng Anh] OB-L3 READY-SCHEMA-PENDING — say it once at start; the app's own "READY <state>" line follows
function warnSchemaHold(app: FastifyInstance, loggerOpt: boolean | object, schemaHold: string): void {
  if (loggerOpt) app.log.warn({ notReady: 'UAR_SCHEMA_PENDING' }, schemaHold); else process.emitWarning(schemaHold, 'BizcitySchema');
}

// [2026-12-06 12:37 AM Johnny Chu - Chu Hoàng Anh] UAR-05B V1 — kiểm sẵn sàng của app: tên hợp lệ, duy nhất, có run, level / timeoutMs đúng kiểu.
function validateReadinessChecks(opts: CreateServerOptions): void {
  const bad: string[] = [];
  const seen = new Set<string>();
  for (const c of opts.readinessChecks ?? []) {
    if (!c || typeof c.name !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(c.name)) bad.push(`readiness check name ${JSON.stringify(c?.name)} must be lowercase, like <module>.<name>`);
    else if (seen.has(c.name)) bad.push(`readiness check ${c.name} is declared twice`);
    else seen.add(c.name);
    if (typeof c?.run !== 'function') bad.push(`readiness check ${c?.name}: run must be a function`);
    if (c?.level !== undefined && c.level !== 'fail' && c.level !== 'warn') bad.push(`readiness check ${c?.name}: level must be 'fail' or 'warn'`);
    if (c?.timeoutMs !== undefined && (!Number.isInteger(c.timeoutMs) || c.timeoutMs < 1)) bad.push(`readiness check ${c?.name}: timeoutMs must be a positive integer`);
  }
  if (bad.length) throw new UarError('UAR_READINESS_INVALID', 'invalid readiness checks', bad, 'Give each check a unique lowercase name and a run function; level is fail or warn.');
}

// [2026-12-06 03:10 AM Johnny Chu - Chu Hoàng Anh] UAR-01c — kiểm vòng nền của app trước khi nạp lõi (tên, chu kỳ, `events: true`).
function validateLoops(opts: CreateServerOptions): void {
  const loops = opts.loops ?? [];
  if (!loops.length) return;
  const bad: string[] = [];
  if (!opts.events) bad.push('loops need `events: true` (they run inside the core event runtime)');
  const seen = new Set<string>();
  for (const l of loops) {
    if (!l || typeof l.name !== 'string' || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(l.name)) bad.push(`loop name ${JSON.stringify(l?.name)} must look like <module>.<name>`);
    else if (seen.has(l.name)) bad.push(`loop name ${l.name} is used twice`);
    else seen.add(l.name);
    if (!Number.isInteger(l?.everyMs) || l.everyMs < 100) bad.push(`loop ${l?.name}: everyMs must be an integer >= 100`);
    if (typeof l?.run !== 'function') bad.push(`loop ${l?.name}: run must be a function`);
  }
  if (bad.length) throw new UarError('UAR_LOOP_INVALID', 'invalid background loops', bad, 'Name loops <module>.<name>, give a period of at least 100 ms, and set events: true.');
}

// [2026-12-31 05:06 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-SERVER-INDEX — migrate()'s runtime role reading + checks, before any connection (D3)
async function runtimeRoleOf(runtimeRole?: string): Promise<{ role?: string; password?: string; rr?: typeof import('@bizcity/platform/db/runtime-role') }> {
  const role = runtimeRole ?? (process.env.APP_RUNTIME_ROLE?.trim() || undefined);
  const password = process.env.APP_RUNTIME_PASSWORD?.trim() || undefined;
  if (!role && !password) return { role, password };
  const rr = await import('@bizcity/platform/db/runtime-role');
  assertRuntimeRole(rr, role, password);
  return { role, password, rr };
}
function assertRuntimeRole(rr: typeof import('@bizcity/platform/db/runtime-role'), role: string | undefined, password: string | undefined): void {
  if (password && !role) throw new rr.RuntimeRoleError('RUNTIME_ROLE_INVALID', 'APP_RUNTIME_PASSWORD is set but APP_RUNTIME_ROLE is not: set the runtime role name too');
  if (role) rr.assertRuntimeRoleName(role); // D3: trước mọi kết nối
  if (password) rr.assertRuntimePassword(password);
}

/**
 * Apply pending core and app migrations under an advisory lock with checksums, then grant data privileges to the runtime role. Run it from the CLI or a deploy job with the migration role; `createServer` never calls it.
 * [2026-12-05 06:10 PM Johnny Chu - Chu Hoàng Anh] UAR-01 (ADR-0012 D5) — thao tác MIGRATE riêng: lõi + nguồn của app, khoá advisory + checksum của runMigrations.
 * `createServer` / `start` không bao giờ gọi hàm này; CLI (`bizcity migrate apply`, UAR-03) và job triển khai gọi, bằng vai migration (DATABASE_URL chủ bảng).
 * Có hàm này để app ngoài monorepo không phải khai `@bizcity/platform` chỉ để migrate (phép thử UAR-AT-01 bắt được).
 * [2026-12-06 10:14 PM Johnny Chu - Chu Hoàng Anh] ADR-0013 (cll:0001) — `runtimeRole` (mặc định env APP_RUNTIME_ROLE; tham số thắng env): sau khi áp migration, tạo vai chạy NOLOGIN NOSUPERUSER NOBYPASSRLS nếu chưa có
 *   và cấp quyền dữ liệu (ensureRuntimeRole). Tên sai ⇒ lỗi TRƯỚC khi kết nối. Chạy lại được. Chỉ ở đây — createServer / start không tạo vai (D2).
 * [2026-12-30 08:21 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN (owner 2026-12-30, option 3) — env APP_RUNTIME_PASSWORD (env only, [2026-12-30 10:10 PM Johnny Chu - Chu Hoàng Anh] so the public signature of migrate() does not change — api-surface): the runtime role also gets LOGIN with it, so the server can log in as the
 *   non-privileged role (DATABASE_URL of .env.run) instead of SET ROLE from the owner. Not set ⇒ the role is left as before (older apps unchanged). Checked before connecting.
 * @bizcity-role DAT RNT
 */
export async function migrate(opts: { migrations?: readonly { name: string; dir: string }[]; log?: (msg: string) => void; runtimeRole?: string } = {}): Promise<string[]> {
  await preflightCore();
  // [2026-12-31 05:06 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-SERVER-INDEX — the runtime role checks moved to runtimeRoleOf() (same order: read env, import, refuse, assert); behaviour unchanged
  const { role, password, rr } = await runtimeRoleOf(opts.runtimeRole);
  const [{ runMigrations }, { PLATFORM_MIGRATIONS_DIR }] = await Promise.all([import('@bizcity/platform/db/migrate'), import('@bizcity/platform/db/paths')]);
  const log = opts.log ?? (() => {});
  const applied = await runMigrations(log, { sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...(opts.migrations ?? [])] });
  if (role) await rr!.ensureRuntimeRole(process.env.DATABASE_URL!, role, log);
  if (role && password) await rr!.ensureRuntimeLogin(process.env.DATABASE_URL!, role, password, log); // [2026-12-30 10:35 PM Johnny Chu - Chu Hoàng Anh] OB-L2-RTLOGIN — be-mat: ensureRuntimeRole keeps its exact signature; the login is a separate, additive export
  return applied;
}

// [2026-12-08 11:55 PM Johnny Chu - Chu Hoàng Anh] S005-ML-3 đợt 2 — CLI / job triển khai đóng pool CSDL của lõi trước khi thoát: process.exit khi pool còn kết nối đang mở
//   làm Node trên Windows sập 0xC0000409 (thấy ở test doctor, 1 / 4 lượt). createServer tự đóng ở close(); hàm này cho thao tác không qua createServer.
// [2026-12-10 11:51 PM Johnny Chu - Chu Hoàng Anh] UAR-06a (AT-32) — xuất CSDL của app (dump + manifest bộ phát hành / lược đồ / số dòng) và khôi phục vào CSDL TRỐNG ở nơi chạy cùng bộ phát hành.
/**
 * Xuất app sang `file` + `file.manifest.json`. Ghi chen giữa lúc xuất ⇒ UAR_STATE (dừng ghi rồi xuất lại). Đóng pool bằng closeDatabase().
 * @bizcity-role TRS
 */
export async function exportInstance(opts: import('./instance-transfer.js').ExportInstanceOptions): Promise<import('./instance-transfer.js').InstanceExportManifest> {
  await preflightCore();
  const { exportInstanceAt } = await import('./instance-transfer.js');
  return exportInstanceAt(opts);
}
// [2026-12-11 10:38 PM Johnny Chu - Chu Hoàng Anh] S046-8 lát 3c-1 — sao lưu dùng chung (thay sao-luu / khoi-phuc-thu / kiem-khoi-phuc riêng của app)
/**
 * Sao lưu vào thư mục (instance export, tên theo giờ UTC), giữ `keep` bản mới nhất. Đóng pool bằng closeDatabase().
 * @bizcity-role TRS
 */
export async function createBackup(opts: import('./backup.js').CreateBackupOptions): Promise<import('./backup.js').CreateBackupReport> {
  await preflightCore();
  const { createBackupAt } = await import('./backup.js');
  return createBackupAt(opts);
}
/**
 * Kiểm một bản sao lưu không cần CSDL: manifest + kích thước + sha256.
 * @bizcity-role TRS
 */
export async function checkBackup(file: string): Promise<import('./backup.js').CheckBackupReport> {
  const { checkBackupFile } = await import('./backup.js');
  return checkBackupFile(file);
}
/**
 * Khôi phục vào CSDL TẠM (tạo bằng adminUrl), chạy móc verify của app, rồi xoá CSDL tạm. Không đụng CSDL đang chạy.
 * @bizcity-role TRS
 */
export async function verifyBackup(opts: import('./backup.js').VerifyBackupOptions): Promise<import('./backup.js').VerifyBackupReport> {
  const { verifyBackupAt } = await import('./backup.js');
  return verifyBackupAt(opts);
}
export { backupPrefixOf, latestInstanceBackup, listInstanceBackups, type CheckBackupReport, type CreateBackupOptions, type CreateBackupReport, type VerifyBackupOptions, type VerifyBackupReport, type VerifyHook } from './backup.js';
/**
 * Khôi phục vào CSDL TRỐNG của DATABASE_URL: kiểm sha256, cùng bộ phát hành (UAR_ARTIFACT_MISMATCH), rồi đối soát lược đồ + số dòng.
 * @bizcity-role TRS
 */
export async function restoreInstance(opts: import('./instance-transfer.js').RestoreInstanceOptions): Promise<import('./instance-transfer.js').RestoreInstanceReport> {
  await preflightCore();
  const { restoreInstanceFrom } = await import('./instance-transfer.js');
  return restoreInstanceFrom(opts);
}

// [2026-12-27 01:35 PM Johnny Chu - Chu Hoàng Anh] L-257 — tài khoản chủ đầu tiên lúc triển khai (`bizcity owner create`): app ngoài monorepo không phải import @bizcity/platform
/**
 * Create the first owner of a tenant (migration role, deploy time): refuses when the tenant is missing, already has an active administrator,
 * or the email is taken. Returns a temporary password to show once; the owner changes it at the first sign-in. Close the pool with closeDatabase().
 * @bizcity-role GRD DAT
 */
export async function createFirstOwner(input: import('@bizcity/platform/core/first-owner').FirstOwnerInput): Promise<import('@bizcity/platform/core/first-owner').FirstOwnerResult> {
  await preflightCore();
  const [{ db }, { createFirstOwner: run }] = await Promise.all([import('@bizcity/platform/db/client'), import('@bizcity/platform/core/first-owner')]);
  return run(db, input);
}

// [2026-12-29 11:38 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — thêm đơn vị / người dùng quyền hạn chế lúc triển khai (`ops tenant add`, `ops user add`); vai migration, KHÔNG action / HTTP / MCP
/**
 * Add one more tenant (migration role, deploy time; the first tenant comes from bootstrap). Refuses an existing code. Writes an audit row.
 * Add its owner next with `createFirstOwner({ tenantCode })`. Close the pool with closeDatabase().
 * @bizcity-role GRD DAT
 */
export async function addTenant(input: import('@bizcity/platform/core/first-owner').AddTenantInput): Promise<import('@bizcity/platform/core/first-owner').AddTenantResult> {
  await preflightCore();
  const [{ db }, { addTenant: run }] = await Promise.all([import('@bizcity/platform/db/client'), import('@bizcity/platform/core/first-owner')]);
  return run(db, input);
}

/**
 * Add a user with a limited role (registered, not admin, without users:write / roles:write) to a tenant (migration role, deploy time).
 * Returns a temporary password to write to a private file once; it must be changed at the first sign-in. Writes an audit row.
 * @bizcity-role GRD DAT
 */
export async function addUser(input: import('@bizcity/platform/core/first-owner').AddUserInput): Promise<import('@bizcity/platform/core/first-owner').AddUserResult> {
  await preflightCore();
  const [{ db }, { addUser: run }] = await Promise.all([import('@bizcity/platform/db/client'), import('@bizcity/platform/core/first-owner')]);
  return run(db, input);
}

// [2026-12-29 11:38 PM Johnny Chu - Chu Hoàng Anh] OB-L4 OPS-TENANT — app ngoài monorepo (tarball) đăng ký vai của nó (vd viewer = documents:read) mà không phải import @bizcity/platform
export { registerRoles, type RoleDef } from '@bizcity/platform/core/roles';
// [2026-12-31 12:29 AM Johnny Chu - Chu Hoàng Anh] OB-L2 FR05 — app ngoài monorepo đăng ký phạm vi khoá API của nó (vd hello:write của mẫu tarball-app), cùng cách registerRoles
export { registerApiScopes } from '@bizcity/platform/core/roles';
// [2027-01-02 08:17 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-432 (chủ duyệt (a) 2027-01-02) — app ngoài monorepo khai vai chính của người không phải quản trị có là ghế toàn đơn vị không (ADR-0024; mặc định: không)
export { definePrimarySeatPolicy } from '@bizcity/platform/core/workspace/seats';

/**
 * Đóng pool CSDL của lõi (sau migrate / installModules / pendingMigrationFiles / createFirstOwner). Gọi lại được.
 * @bizcity-role RNT
 */
export async function closeDatabase(): Promise<void> {
  const { closeDb } = await import('@bizcity/platform/db/client');
  await closeDb();
}

// [2026-12-28 07:50 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB05R2 — cầu cho `bizcity migrate draft` (thêm, không đổi hàm có sẵn): diff khai báo thực thể ↔ CSDL, chỉ đọc
/**
 * Diff entity declarations (defineEntity) against the live database in one read-only transaction and return, per entity, the SQL a person reviews
 * (add table / column / index, nullability, defaults, widening, row-level security) plus the changes refused as destructive. Never runs DDL.
 * @bizcity-role DAT
 */
export async function draftEntityMigration(entities: readonly unknown[]): Promise<import('@bizcity/platform/entity/migration-draft').EntityDiff[]> {
  await preflightCore();
  const [{ db }, { draftEntityMigration: run }] = await Promise.all([import('@bizcity/platform/db/client'), import('@bizcity/platform/entity/migration-draft')]);
  return run(db, entities as never);
}
/**
 * Text of the migration draft file for the diffs of `draftEntityMigration`, or `null` when nothing would change.
 * @bizcity-role DAT
 */
export async function renderMigrationDraft(diffs: readonly import('@bizcity/platform/entity/migration-draft').EntityDiff[], header: { generatedAt: string; source?: string }): Promise<string | null> {
  const { renderMigrationDraft: render } = await import('@bizcity/platform/entity/migration-draft');
  return render(diffs, header);
}

/**
 * List the core and app migration files that are not applied yet (`bizcity migrate plan`). Reads the migration ledger only; an applied file that was edited fails with a checksum error.
 * [2026-12-08 09:30 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-35 — `bizcity migrate plan` (và `migrate apply --dry-run`): tệp migration CHƯA áp của lõi + nguồn app, cùng danh sách
 *   readiness dùng (UAR_SCHEMA_PENDING). Chỉ đọc sổ; tệp đã áp bị sửa ⇒ ném lỗi checksum như migrate.
 * @bizcity-role DAT
 */
export async function pendingMigrationFiles(opts: { migrations?: readonly { name: string; dir: string }[] } = {}): Promise<string[]> {
  await preflightCore();
  const [{ pendingMigrations }, { PLATFORM_MIGRATIONS_DIR }] = await Promise.all([import('@bizcity/platform/db/migrate'), import('@bizcity/platform/db/paths')]);
  return pendingMigrations(undefined, { sources: [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...(opts.migrations ?? [])] });
}

/**
 * Pending migrations plus every pending file that drops data, with the verdict `migrate apply` will reach (`refused` / `reviewed` / `legacy`), file, line and statement
 * (`bizcity migrate plan`, `migrate apply --dry-run`). Same scan as the guard in the migration runner; reads the migration ledger only.
 * [2026-12-29 12:02 PM Johnny Chu - Chu Hoàng Anh] OB-L3 LEAN-04 — người vận hành thấy lần từ chối MIGRATION_DESTRUCTIVE_UNREVIEWED trước khi áp; pendingMigrationFiles giữ nguyên.
 * @bizcity-role DAT
 */
export async function pendingMigrationReview(opts: { migrations?: readonly { name: string; dir: string }[] } = {}): Promise<{ pending: string[]; destructive: import('@bizcity/platform/db/migration-safety').DestructiveFile[] }> {
  await preflightCore();
  const [{ pendingMigrations, planMigrations }, { PLATFORM_MIGRATIONS_DIR }, { reviewPendingMigrations }, { readFile }] = await Promise.all([
    import('@bizcity/platform/db/migrate'), import('@bizcity/platform/db/paths'), import('@bizcity/platform/db/migration-safety'), import('node:fs/promises')]);
  const sources = [{ name: 'core', dir: PLATFORM_MIGRATIONS_DIR }, ...(opts.migrations ?? [])];
  const pending = await pendingMigrations(undefined, { sources });
  const want = new Set(pending);
  const files = await Promise.all(planMigrations({ sources }).filter((m) => want.has(m.file)).map(async (m) => ({ file: m.file, source: m.source, sql: await readFile(m.full, 'utf8') })));
  return { pending, destructive: reviewPendingMigrations(files) };
}

/**
 * Install modules in dependency order: hash each module folder, record it in `module_registry` and run its lifecycle hooks. Run it from a deploy job or the CLI with the migration role; `createServer` never calls it.
 * [2026-12-07 11:40 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-01 — thao tác CÀI / GỠ module riêng, cạnh `migrate`: app ngoài monorepo (chỉ khai @bizcity/server + module-sdk)
 * không phải import `@bizcity/platform/core/module-lifecycle`. Chạy bằng vai migration từ job triển khai / CLI; `createServer` không bao giờ gọi.
 * Cùng hàm lõi (installModules / uninstallModules, ADR-0011 D1, Q-UAR-7): thứ tự theo phụ thuộc, băm thư mục, sổ module_registry, hook vòng đời.
 * @bizcity-role RNT
 */
export async function installModules(modules: readonly ServerModule[], opts: Omit<InstallOptions, 'connectionString'> & { connectionString?: string }): Promise<InstallReport> {
  await preflightCore();
  const { installModules: run } = await import('@bizcity/platform/core/module-lifecycle');
  // [2026-12-28 06:47 PM Johnny Chu - Chu Hoàng Anh] CER-A4 — đường cài của Runner / ops / CLI luôn kiểm theo host DẪN XUẤT (cổng đã đăng ký, thư viện đã nạp) khi người gọi không truyền host
  return run(modules as never, { ...opts, host: opts.host ?? await hostDescription() });
}
/**
 * What this host really provides, derived at call time from the registered ports and the loaded libraries (never a hand-kept list).
 * `installModules` uses it when no `host` is passed, so a module whose required capability, port, library or read view is missing is refused
 * (or marked degraded when its manifest says so) before anything is written.
 * [2026-12-28 06:47 PM Johnny Chu - Chu Hoàng Anh] CER-A4 — một hàm cho CLI và Runner (lane T sở hữu danh mục năng lực của host, dẫn xuất lúc chạy)
 * @bizcity-role RNT POL
 */
export async function hostDescription(): Promise<PlanHost> {
  const { hostDescription: derive } = await import('@bizcity/platform/core/host-description');
  return derive();
}
/**
 * Gỡ mềm (Q-UAR-7): dữ liệu + schema còn nguyên, cài lại ⇒ reinstall. Bị chặn khi module khác đang cài cần nó.
 * @bizcity-role RNT
 */
export async function uninstallModules(modules: readonly ServerModule[], keys: readonly string[], opts: { by: string; log?: (s: string) => void }): Promise<UninstallReport> {
  await preflightCore();
  const { uninstallModules: run } = await import('@bizcity/platform/core/module-lifecycle');
  return run(modules as never, keys, opts);
}
// [2026-12-08 10:45 PM Johnny Chu - Chu Hoàng Anh] UAR-AT-35 — `bizcity module uninstall --dry-run`: hàm riêng (không đổi chữ ký uninstallModules đã phát hành — api-surface coi đổi kiểu tham số là phá vỡ)
/**
 * Kế hoạch gỡ: cùng luật chặn của uninstallModules, không chạy hook, không ghi sổ. `planned` = module sẽ gỡ theo thứ tự.
 * @bizcity-role RNT
 */
export async function planUninstallModules(modules: readonly ServerModule[], keys: readonly string[]): Promise<UninstallReport> {
  await preflightCore();
  const { uninstallModules: run } = await import('@bizcity/platform/core/module-lifecycle');
  return run(modules as never, keys, { by: 'dry-run', dryRun: true });
}

async function loadCore() {
  const [{ default: Fastify }, zp, kysely, client, migrate, paths, rc, http, auth, actions, about, screen, entity, plan, life, reg, version, ri, met, tr, err, lg, ev, rep, insp, tp] = await Promise.all([
    import('fastify'), import('fastify-type-provider-zod'), import('kysely'),
    import('@bizcity/platform/db/client'), import('@bizcity/platform/db/migrate'), import('@bizcity/platform/db/paths'),
    import('@bizcity/platform/core/request-context'), import('@bizcity/platform/core/http'), import('@bizcity/platform/core/auth'),
    import('@bizcity/platform/core/actions'), import('@bizcity/platform/core/about'), import('@bizcity/platform/entity/screen'),
    import('@bizcity/platform/entity/entity'), import('@bizcity/platform/core/module-plan'), import('@bizcity/platform/core/module-lifecycle'),
    import('@bizcity/platform/core/module-registry'), import('@bizcity/platform/core/version'),
    import('@bizcity/platform/core/registry-index'),
    import('@bizcity/platform/core/metrics'), import('@bizcity/platform/core/tracing'), import('@bizcity/platform/core/errors'),
    import('@bizcity/platform/core/logger'), import('@bizcity/platform/core/events'),
    import('@bizcity/platform/inspect/repair-actions'),
    import('@bizcity/platform/inspect/actions'),
    import('@bizcity/platform/core/security/trusted-proxy'),
  ]);
  return {
    Fastify, validatorCompiler: zp.validatorCompiler, serializerCompiler: zp.serializerCompiler, sql: kysely.sql,
    db: client.db, closeDb: client.closeDb, pendingMigrations: migrate.pendingMigrations, registerMigrationSources: migrate.registerMigrationSources, PLATFORM_MIGRATIONS_DIR: paths.PLATFORM_MIGRATIONS_DIR,
    registerRequestContext: rc.registerRequestContext, registerErrorHandler: http.registerErrorHandler, ok: http.ok, authPlugin: auth.authPlugin,
    mountActions: actions.mountActions, mountedActions: actions.mountedActions, aboutMetaAction: about.aboutMetaAction, screensMetaAction: screen.screensMetaAction, menuMetaAction: screen.menuMetaAction,
    entitiesMetaAction: entity.entitiesMetaAction, registrySnapshot: ri.registrySnapshot, checkRegistry: ri.checkRegistry, recordServerModules: ri.recordServerModules, releaseServerModules: ri.releaseServerModules, registryMetaAction: ri.registryMetaAction, planModules: plan.planModules, registerModules: life.registerModules, MODULE_ACTIONS: life.MODULE_ACTIONS, REPAIR_ACTIONS: rep.REPAIR_ACTIONS, INSPECTOR_ACTIONS: insp.INSPECTOR_ACTIONS,
    moduleHealth: life.moduleHealth, setModuleLoadReport: life.setModuleLoadReport, readRegistry: reg.readRegistry, markModulesUnloaded: reg.markModulesUnloaded, decideLoad: reg.decideLoad, hashModuleDir: reg.hashModuleDir, moduleDirEscapes: reg.moduleDirEscapes, BUILD_VERSION: version.BUILD_VERSION,
    pool: client.pool, metrics: met.metrics, renderMetrics: met.renderMetrics, collect: met.collect,
    initTracing: tr.initTracing, tracingSdkMissing: tr.tracingSdkMissing, shutdownTracing: tr.shutdownTracing, startServerSpan: tr.startServerSpan, runInScope: tr.runInScope,
    endServerSpan: tr.endServerSpan, currentTraceId: tr.currentTraceId, Errors: err.Errors, loggerOptions: lg.loggerOptions,
    parseTrustedProxies: tp.parseTrustedProxies, registerTrustedProxies: tp.registerTrustedProxies,
    startEventRuntime: ev.startEventRuntime, registerEventLoop: ev.registerEventLoop,
  };
}
