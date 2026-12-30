// @bizcity-layer P data
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 03:27 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LEAN-05-F1 — after `instance restore` (pg_restore --no-acl) the runtime role holds no privilege until
//   `migrate apply` with APP_RUNTIME_ROLE grants it again. Every query then fails with 42501 and sign-in used to answer 422 POSTING_FAILED, which says nothing
//   about the cause. This probe says whether the role the app runs as holds a privilege on NO table at all, so the error and readiness can name the fix.
//   A 42501 on a role that holds some grants (a revoke on purpose, a trigger) is not this case and keeps its own answer.
import { sql } from 'kysely';
import { env } from '../config/env.js';
import { db } from './client.js';

/** Tables of the app schema and how many of them the role the app runs as may read. */
export interface RuntimeGrantState { role: string; tables: number; readable: number }

const TTL_MS = 5_000;
let cached: { at: number; state: RuntimeGrantState | null } | null = null;

/**
 * Tables in schema `public` and how many the runtime role (`DB_SET_ROLE`, or the login role when unset) may SELECT. Runs on the core pool, as that role
 * (no RESET ROLE, no other role). `null` when the probe itself cannot run. Cached 5 s: it is called on an error path.
 * @bizcity-role GRD DAT
 */
export async function runtimeGrantState(): Promise<RuntimeGrantState | null> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.state;
  let state: RuntimeGrantState | null = null;
  try {
    const role = env.DB_SET_ROLE ?? null;
    const r = (await sql<{ role: string; tables: number; readable: number }>`SELECT coalesce(${role}::text, current_user::text) AS role, count(*)::int AS tables,
        count(*) FILTER (WHERE has_table_privilege(coalesce(${role}::text, current_user::text), c.oid, 'SELECT'))::int AS readable
      FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND c.relkind IN ('r', 'p')`.execute(db)).rows[0];
    state = r ? { role: r.role, tables: r.tables, readable: r.readable } : null;
  } catch { state = null; } // nuot-loi: the probe is only a diagnosis on an error path; unknown ⇒ the caller keeps its usual answer
  cached = { at: Date.now(), state };
  return state;
}

/**
 * True only when the probe ran and the runtime role may read none of the app's tables (the state right after a restore, before the grant).
 * @bizcity-role GRD
 */
export async function runtimeRoleHasNoGrants(): Promise<boolean> {
  const s = await runtimeGrantState();
  return !!s && s.tables > 0 && s.readable === 0;
}

/** Tests only: forget the cached answer. @bizcity-role TST */
export function resetRuntimeGrantCache(): void { cached = null; }

/** The operator's fix, in one place for the error, readiness and doctor. @bizcity-role CTR */
export const RUNTIME_ROLE_NO_GRANTS_REMEDY = 'the runtime role has no grants on this database (after a restore?): run `bizcity migrate apply` with APP_RUNTIME_ROLE set to the runtime role';
