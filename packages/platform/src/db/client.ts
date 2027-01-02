// @bizcity-layer P+A data
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-10-29 10:24 PM Johnny Chu - Chu Hoàng Anh] INIT — khởi tạo Bizcity Core Framework: sổ cái chỉ thêm, cửa nạp sự việc, CANON, hợp đồng, bộ kiểm chuẩn.
// [2026-10-30 09:58 AM Johnny Chu - Chu Hoàng Anh] PHASE-002 — nhãn lớp @bizcity-layer, đồ thị phụ thuộc mốc, bản nháp API module-sdk.
// [2026-10-30 12:10 PM Johnny Chu - Chu Hoàng Anh] ADR-0007 — chuẩn hoá mã lỗi, quan sát, bộ giám sát, cài nhanh, kiến trúc, đóng góp.
// [2026-10-30 09:23 PM Johnny Chu - Chu Hoàng Anh] PHASE-007 — cô lập đơn vị bằng RLS.
// [2026-11-01 12:04 AM Johnny Chu - Chu Hoàng Anh] PHASE-018 — readWithTimeout: giao dịch chỉ đọc có statement_timeout cho bộ thu số đo (trần thời gian ở CSDL, không hẹn giờ — SC-EVT-1)
// [2026-11-01 04:13 PM Johnny Chu - Chu Hoàng Anh] ADR-0010 — OpenTelemetry từ lõi (PHASE-018 W5): span ở khớp nối Platform + cổng Kernel, lọc thuộc tính, traceparent qua outbox
// [2026-11-01 04:20 PM Johnny Chu - Chu Hoàng Anh] PHASE-010 — dời từ apps/api/src/db/client.ts sang packages/platform (@bizcity/platform, D010-7 chặng 2); import tương đối viết lại theo chỗ mới
// [2026-11-21 09:23 PM Johnny Chu - Chu Hoàng Anh] PHASE-039 — B1 (ADR-0036): `pool` là pool của site ngầm định, đăng ký vào bộ định tuyến db/site.ts; mỗi lần mượn kết nối lấy pool của site đang chạy (poolOf); đóng db = đóng mọi pool site
/**
 * Kết nối PostgreSQL dùng chung cho toàn ứng dụng.
 *
 * - `db`   : đối tượng Kysely để viết truy vấn có kiểm tra kiểu.
 * - `Db`   : kiểu của db HOẶC một giao dịch (Transaction) — các repository nhận
 *            tham số kiểu này để chạy được cả trong và ngoài giao dịch.
 */
import { Kysely, PostgresDialect, sql, type LogEvent, type Transaction } from 'kysely';
import pg from 'pg';
import { env } from '../config/env.js';
import type { Database } from './types.js';
import { observeDbQuery } from '../core/metrics.js';
import { currentRequest } from '../core/request-context.js';
import { traceDbQuery } from '../core/tracing.js';
// [2026-11-29 02:49 PM Johnny Chu - Chu Hoàng Anh] S006-I1-2 — Bàn soi (ADR-0006): câu SQL theo nơi gọi, chỉ trong bộ nhớ; tắt ⇒ trả về ngay
import { inspectDbQuery } from '../inspect/collector.js';
import { DB_TIMEOUT_CODE, runtimePoolTimeouts, settledWithin, SHUTDOWN_GRACE_MS, withDbTimeout } from './timeouts.js';
import { endSystemPools } from './system-pool.js';
import { currentSiteId, DEFAULT_SITE_ID, endAllSitePools, guardPoolClient, LAZY_POOL, poolOf, registerSitePool, watchPoolErrors } from './site.js';
import { provideCapability } from '../core/capabilities.js';
// [2026-12-31 02:40 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-335 host-capabilities-derived — năng lực lõi khai ở phân hệ cấp nó (hostDescription đọc sổ): giao dịch theo đơn vị: pool đặt bizcity.tenant_id (RLS) mỗi lần mượn kết nối
provideCapability('db/client', 'data.tenant-tx');

// numeric (1700) và int8 (20): giữ dạng chuỗi để không mất chính xác; date (1082): giữ chuỗi YYYY-MM-DD.
pg.types.setTypeParser(1082, (v) => v);

/**
 * Pool của site ngầm định (DATABASE_URL). Chế độ một site (PHASE-039 B1) chỉ có site này; mã cũ dùng thẳng `pool` (migration,
 * script cài đặt, số đo) vẫn chạy như trước. Truy vấn nghiệp vụ đi qua `db`, mượn kết nối theo site đang chạy (db/site.ts).
 */
// [2026-12-10 09:13 PM Johnny Chu - Chu Hoàng Anh] L-182 — tạo pool LƯỜI ở lần dùng đầu: nạp module không đọc env (env sai ⇒ điểm vào báo UAR_CONFIG_MISSING một dòng)
let realPool: pg.Pool | undefined;
function defaultPool(): pg.Pool {
  if (!realPool) {
    // [2026-12-31 04:07 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 — connect / statement (/ query) limits from env (L-324)
    realPool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10, ...runtimePoolTimeouts() });
    watchPoolErrors(realPool);
  }
  return realPool;
}
/**
 * Lazily created `pg.Pool` for the default site (`DATABASE_URL`, max 10), exposed through a proxy for legacy direct use; business queries should go through `db`.
 * @bizcity-role DAT ADP
 */
export const pool: pg.Pool = new Proxy({} as pg.Pool, {
  get(_t, k) {
    if (k === LAZY_POOL) return true;
    const p = defaultPool();
    const v = Reflect.get(p, k, p);
    return typeof v === 'function' ? v.bind(p) : v;
  },
  set: (_t, k, v) => Reflect.set(defaultPool(), k, v),
  has: (_t, k) => Reflect.has(defaultPool(), k),
});
registerSitePool(DEFAULT_SITE_ID, pool);

/**
 * Cô lập đơn vị ở tầng CSDL (RLS, migration 0041, PHASE-007): mỗi lần mượn kết nối, đặt bizcity.tenant_id = đơn vị của yêu cầu
 * đang chạy (core/request-context.ts), hoặc rỗng khi không có (migration, seed, dispatcher, đăng nhập). Mỗi lần mượn đều ghi lại từ đầu
 * (một câu, cả bizcity.tenant_scope = rỗng) — không tin trạng thái kết nối để lại (H0, L-319). Đặt ngoài giao dịch (set_config(..., false)) nên giữ qua BEGIN / ROLLBACK.
 */
// [2026-12-31 04:07 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 — L-324: the whole checkout (pool wait + the H0 reset below) is bounded by DB_CONNECT_TIMEOUT_MS. A frozen server left the reset
//   statement waiting forever on a warm connection. A connection that arrives late is released with an error (the pool drops it). The H0 statement is unchanged.
// [2026-12-31 07:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 L-383 — pg-pool's own wait limit (connectionTimeoutMillis) rejects with "timeout exceeded when trying to connect" and no code, so the error
//   handler answered a bare 500. It is the same fault as the checkout limit below: the same named 503 (BIZCITY_DB_TIMEOUT ⇒ DB_TIMEOUT).
async function connectOf(p: pg.Pool): Promise<pg.PoolClient> {
  try { return await p.connect(); } catch (err) {
    if (!/timeout exceeded when trying to connect/i.test(String((err as Error)?.message))) throw err;
    throw Object.assign(new Error('No database connection became free in time (pool wait)'), { code: DB_TIMEOUT_CODE, cause: err });
  }
}
// [2026-12-31 07:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — checkout takes the pool to borrow from: the site's runtime pool (default) or its side pool.
async function checkout(pick: () => pg.Pool = poolOf): Promise<pg.PoolClient> {
  {
    // Site trước, đơn vị sau (ADR-0036): pool chọn database của site; RLS bên trong database đó chọn đơn vị như trước.
    const client = guardPoolClient(await connectOf(pick())); // [2026-12-10 08:55 AM Johnny Chu - Chu Hoàng Anh] L-202 — kết nối đang mượn rơi không làm sập tiến trình
    const want = currentRequest()?.tenantId ?? '';
    // [2026-11-21 Nguyễn Văn Thủy] kèm chi nhánh đang làm việc của yêu cầu (sổ chứng từ chung ghi nơi lập, 0177) (đóng góp)
    const wb = currentRequest()?.workBranch ?? '';
    // [2026-12-31 03:26 AM Johnny Chu - Chu Hoàng Anh] OB-L3 POOL-STATE-RESET (H0, L-319) — every checkout writes the RLS state from scratch, in one statement:
    //   bizcity.tenant_scope back to '' and bizcity.tenant_id / branch to this request's values (and the role again when DB_SET_ROLE is set).
    //   Before: tenant_scope was never reset and tenant_id only when the cached key changed, so a session-level set_config left by one request
    //   (an injection, a module's own SQL) reached the next request on the same connection — other tenants included. No cache now: the session is not trusted.
    try {
      if (env.DB_SET_ROLE) await client.query(`SELECT set_config('role', $3, false), set_config('bizcity.tenant_scope', '', false), set_config('bizcity.tenant_id', $1, false), set_config('bizcity.chi_nhanh_lam_viec', $2, false)`, [want, wb, env.DB_SET_ROLE]);
      else await client.query(`SELECT set_config('bizcity.tenant_scope', '', false), set_config('bizcity.tenant_id', $1, false), set_config('bizcity.chi_nhanh_lam_viec', $2, false)`, [want, wb]);
    } catch (err) {
      client.release(err as Error);
      throw err;
    }
    return client;
  }
}
// [2026-12-31 07:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — SIDE POOL, one per site (same login, same per-checkout tenant / role reset, 2 connections): for the few writes that must commit on their own
//   while an action's transaction is open — sign-in / token throttles, failure counters and locks, revoking a reused refresh family. They used the
//   runtime pool, so each such request held one runtime connection and waited for a second: about as many sign-ins at once as the pool has
//   connections starved it, on a HEALTHY database, until the connect limit (L-382). The side pool cannot starve the runtime pool, and its wait is
//   always bounded (DB_CONNECT_TIMEOUT_MS, or 5 s when that is 0): no free side connection ⇒ named 503, the sign-in is never let through uncounted.
const sides = new Map<string, pg.Pool>();
const sideConnectMs = (): number => (env.DB_CONNECT_TIMEOUT_MS > 0 ? env.DB_CONNECT_TIMEOUT_MS : 5_000);
function sidePoolOf(): pg.Pool {
  const id = currentSiteId();
  const got = sides.get(id);
  if (got) return got;
  const cs = (poolOf(id) as unknown as { options?: { connectionString?: string } }).options?.connectionString;
  if (!cs) return poolOf(id); // a pool registered without an address (tests, provisioning): borrow from it as before
  // [2026-12-31 08:27 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — a quiet site drops its side connections after 10 s; named so pg_stat_activity can count them
  const p = new pg.Pool({ connectionString: cs, max: 2, ...runtimePoolTimeouts(), idleTimeoutMillis: 10_000, connectionTimeoutMillis: sideConnectMs(), application_name: 'bizcity-side' });
  watchPoolErrors(p);
  sides.set(id, p);
  return p;
}
async function endSidePools(): Promise<void> {
  const all = [...sides.values()];
  sides.clear();
  await Promise.all(all.map((p) => p.end()));
}
const tenantPool = {
  connect: (): Promise<pg.PoolClient> => withDbTimeout(checkout(), env.DB_CONNECT_TIMEOUT_MS, 'checkout', (c) => c.release(new Error('checkout timed out'))),
  // [2026-12-31 03:23 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the system pools close with the runtime pools
  // [2026-12-31 07:55 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-382 — and the side pools
  end: async () => { await Promise.all([endAllSitePools(), endSystemPools(), endSidePools()]); },
};
const sidePool = {
  connect: (): Promise<pg.PoolClient> => withDbTimeout(checkout(sidePoolOf), sideConnectMs(), 'side checkout', (c) => c.release(new Error('checkout timed out'))),
  end: endSidePools,
};
const logQuery = (e: LogEvent): void => {
  observeDbQuery(e.query.sql, e.queryDurationMillis, e.level === 'error');
  traceDbQuery(e.query.sql, e.queryDurationMillis, e.level === 'error');
  inspectDbQuery(e.query.sql, e.queryDurationMillis, e.level === 'error');
};

/**
 * Shared Kysely instance whose pool picks the current site's database and sets `bizcity.tenant_id` (RLS) per connection from the request context; logs query metrics and spans.
 * @bizcity-role DAT GRD
 */
export const db = new Kysely<Database>({
  dialect: new PostgresDialect({ pool: tenantPool }),
  // Số đo thời gian / lỗi truy vấn cho Prometheus (bizcity_db_query_duration_seconds) — chỉ loại câu, không nội dung SQL.
  // Span CSDL (S5, ADR-0010): loại câu + bảng, chỉ khi đang có span cha; không câu SQL, không tham số.
  log: logQuery,
});

/**
 * Kysely on the current site's side pool (2 connections, bounded wait): for writes that must commit on their own while an action's transaction is
 * open (throttles, failure counters, locks, revoking a reused refresh family). Never for ordinary reads or writes: those use the action's `tx`.
 * @bizcity-role DAT GRD
 */
export const sideDb = new Kysely<Database>({ dialect: new PostgresDialect({ pool: sidePool }), log: logQuery });

/**
 * Kysely handle accepted by data functions: either the root `Kysely<Database>` or an open `Transaction<Database>`.
 * @bizcity-role CTR DAT
 */
export type Db = Kysely<Database> | Transaction<Database>;

/**
 * Giao dịch CHỈ ĐỌC có trần thời gian ở CSDL (statement_timeout cục bộ của giao dịch): câu quá giờ bị PostgreSQL huỷ, kết nối
 * trả về pool. Bộ thu số đo dùng để một câu đếm chậm không treo lượt đọc /metrics, không giữ kết nối của đường ghi sổ.
 * @bizcity-role DAT
 */
export async function readWithTimeout<T>(ms: number, fn: (tx: Transaction<Database>) => Promise<T>): Promise<T> {
  return db.transaction().execute(async (trx) => {
    await sql`SET TRANSACTION READ ONLY`.execute(trx);
    await sql`SELECT set_config('statement_timeout', ${String(ms)}, true)`.execute(trx);
    return fn(trx);
  });
}

/**
 * Đổi giá trị numeric (chuỗi) sang number. Dùng ở tầng repository.
 * @bizcity-role FND DAT
 */
export function toNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined) return 0;
  return typeof value === 'number' ? value : Number(value);
}

/**
 * Destroy the shared `db` instance, ending all site connection pools; call on shutdown.
 * @bizcity-role DAT RNT
 */
export async function closeDb(): Promise<void> {
  // [2027-01-01 06:41 PM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 L-415 — bounded: a connection busy on a frozen server kept db.destroy() (pool.end) waiting forever
  if (await settledWithin(db.destroy(), SHUTDOWN_GRACE_MS)) return;
  const l = await import('../core/logger.js').catch(() => null);
  l?.writeSync('warn', { evt: 'bizcity.db.close_abandoned', graceMs: SHUTDOWN_GRACE_MS, msg: 'Đóng pool CSDL quá hạn — bỏ kết nối còn bận (CSDL không trả lời) và đi tiếp' }, { service: 'api' });
}
