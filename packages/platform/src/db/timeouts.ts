// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer P+A data
// [2026-12-31 04:07 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 7 — L-323: time limits of the runtime pool, one place. Before: no connect / checkout / statement limit, so a frozen
//   PostgreSQL (process stopped, sockets still open) made every request and the readiness probe wait forever.
import type pg from 'pg';
import { env } from '../config/env.js';

/**
 * Error code of a database wait that ran past its limit (checkout, readiness); answered as 503 NOT_READY with reason DB_TIMEOUT.
 * @bizcity-role CTR DAT
 */
export const DB_TIMEOUT_CODE = 'BIZCITY_DB_TIMEOUT';

/**
 * What to do when the database does not answer in time.
 * @bizcity-role CTR DAT
 */
export const DB_TIMEOUT_REMEDY = 'check that PostgreSQL is running and reachable (disk, VM, network), then retry; limits: DB_CONNECT_TIMEOUT_MS, DB_STATEMENT_TIMEOUT_MS, DB_READY_TIMEOUT_MS';

/**
 * Pool options from DB_CONNECT_TIMEOUT_MS / DB_STATEMENT_TIMEOUT_MS / DB_QUERY_TIMEOUT_MS (0 = that limit is off). Used by the default and per-site runtime pools.
 * @bizcity-role DAT ADP
 */
export function runtimePoolTimeouts(): Pick<pg.PoolConfig, 'connectionTimeoutMillis' | 'statement_timeout' | 'query_timeout'> {
  return {
    ...(env.DB_CONNECT_TIMEOUT_MS > 0 ? { connectionTimeoutMillis: env.DB_CONNECT_TIMEOUT_MS } : {}),
    ...(env.DB_STATEMENT_TIMEOUT_MS > 0 ? { statement_timeout: env.DB_STATEMENT_TIMEOUT_MS } : {}),
    ...(env.DB_QUERY_TIMEOUT_MS > 0 ? { query_timeout: env.DB_QUERY_TIMEOUT_MS } : {}),
  };
}

/**
 * Resolves like `work`, or rejects with code BIZCITY_DB_TIMEOUT after `ms` (0 = no limit). `onLate` gets a result that arrives after the limit (to release it).
 * @bizcity-role DAT ADP
 */
export function withDbTimeout<T>(work: Promise<T>, ms: number, what: string, onLate?: (v: T) => void): Promise<T> {
  if (!(ms > 0)) return work;
  let timer: NodeJS.Timeout | undefined; let late = false;
  return Promise.race([
    work.then((v) => { if (late) onLate?.(v); return v; }, (e) => { throw e; }),
    new Promise<never>((_, no) => { timer = setTimeout(() => { late = true; no(Object.assign(new Error(`The database did not answer within ${ms} ms (${what})`), { code: DB_TIMEOUT_CODE })); }, ms); }),
  ]).finally(() => clearTimeout(timer));
}
