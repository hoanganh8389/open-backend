// @bizcity-layer P data
// [2026-12-31 03:23 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — the system login's own pool, one per site: withSystemScope runs here when the runtime login is not a member of the system role.
/**
 * POOL HỆ THỐNG (H1, migration 0042). Từ 0042 chỉ thành viên vai hệ thống của database mở được `bizcity.tenant_scope = 'all'`. Máy chủ đăng nhập
 * bằng vai chạy (APP_RUNTIME_PASSWORD) thì không phải thành viên: câu tra trước khi biết đơn vị (withSystemScope) chạy trên một kết nối RIÊNG của
 * đăng nhập hệ thống `<vai chạy>_sys`. SQL chạy trên kết nối của vai chạy (tiêm SQL, SQL riêng của module) không chạm được kết nối này.
 *
 * Địa chỉ: DB_SYSTEM_URL (site ngầm định) nếu có; không thì dựng từ địa chỉ của pool site — cùng máy, cùng database, user `<user>_sys`, mật khẩu suy
 * từ mật khẩu của vai chạy (systemLoginPassword) — không cần bí mật thứ hai. Pool nhỏ (2 kết nối), cùng trần thời gian với pool chạy.
 * @bizcity-role DAT GRD
 */
import { Kysely, PostgresDialect } from 'kysely';
import pg from 'pg';
import { env } from '../config/env.js';
import type { Database } from './types.js';
import { DEFAULT_SITE_ID, poolOf, watchPoolErrors } from './site.js';
import { runtimePoolTimeouts } from './timeouts.js';
import { systemLoginName, systemLoginPassword } from './runtime-role.js';

const systems = new Map<string, { db: Kysely<Database>; pool: pg.Pool }>();

/**
 * Address of the system login for `siteId`: DB_SYSTEM_URL for the default site when set, otherwise the site pool's own address with user `<user>_sys`
 * and the derived password. Null when it cannot be built (no address, no password in it, or the user is already a `_sys` login).
 * @bizcity-role DAT GRD
 */
export function systemUrlOf(siteId: string): string | null {
  if (siteId === DEFAULT_SITE_ID && env.DB_SYSTEM_URL) return env.DB_SYSTEM_URL;
  const cs = (poolOf(siteId) as unknown as { options?: { connectionString?: string } }).options?.connectionString;
  if (!cs) return null;
  let u: URL;
  try { u = new URL(cs); } catch { return null; }
  const user = decodeURIComponent(u.username); const pass = decodeURIComponent(u.password);
  if (!user || !pass || user.endsWith('_sys')) return null;
  try { u.username = systemLoginName(user); } catch { return null; }
  u.password = systemLoginPassword(pass);
  return u.toString();
}

/**
 * Kysely on the system login's pool for `siteId` (created on first use). Null when no system address can be built.
 * @bizcity-role DAT GRD
 */
export function systemDbOf(siteId: string): Kysely<Database> | null {
  const got = systems.get(siteId);
  if (got) return got.db;
  const url = systemUrlOf(siteId);
  if (!url) return null;
  const pool = new pg.Pool({ connectionString: url, max: 2, ...runtimePoolTimeouts() });
  watchPoolErrors(pool);
  const db = new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
  systems.set(siteId, { db, pool });
  return db;
}

/**
 * Close every system pool (with the runtime pools, on shutdown).
 * @bizcity-role DAT RNT
 */
export async function endSystemPools(): Promise<void> {
  const all = [...systems.values()];
  systems.clear();
  await Promise.all(all.map((s) => s.pool.end()));
}
