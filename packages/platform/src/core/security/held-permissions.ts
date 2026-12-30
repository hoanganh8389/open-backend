// @bizcity-layer P permissions
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-29 10:58 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A4 (ADR-0028) — quyền mới của module bắt đầu "chưa cấp": ghi lúc cài (module_registry.permissions_seen), đọc lúc tính quyền
/**
 * NEW MODULE PERMISSIONS START UNGRANTED. A module names the roles that get each of its permissions by default. Before, a permission added by an
 * upgrade reached those roles in every tenant at once, with nobody asked. Now the installer records when each permission first appeared, and a
 * permission that appeared after a tenant was created is held there until an administrator releases it (or allows it in a role of their own).
 */
import { sql } from 'kysely';
import type { Db } from '../../db/client.js';

/** Permission → time first seen (database text), null = present before this record existed. */
type Seen = Record<string, string | null>;

/**
 * Merge the permissions a module declares now into its record. `seen` null means nothing was ever recorded: on a first install every permission is
 * new, on an already installed module they are all the baseline. A permission renamed with `aliases` keeps the date of its old name.
 * Returns the new record and the keys that are new in this run.
 * @bizcity-role POL GRD
 */
export function mergeSeenPermissions(seen: Seen | null, declared: readonly { key: string; aliases?: readonly string[] }[], firstInstall: boolean, now: string): { seen: Seen; added: string[] } {
  const out: Seen = { ...seen }, added: string[] = [];
  for (const p of declared) {
    if (Object.hasOwn(out, p.key)) continue;
    const old = p.aliases?.find((a) => Object.hasOwn(out, a));
    if (old !== undefined) out[p.key] = out[old]!;
    else if (seen === null && !firstInstall) out[p.key] = null;
    else { out[p.key] = now; added.push(p.key); }
  }
  return { seen: out, added };
}

const heldSql = (tenant: ReturnType<typeof sql>) => sql<{ permission: string; since: Date }>`
  SELECT e.key AS permission, e.value::timestamptz AS since
    FROM module_registry m CROSS JOIN LATERAL jsonb_each_text(m.permissions_seen) e JOIN tenants t ON t.id = ${tenant} AND e.value::timestamptz >= t.created_at
   WHERE NOT EXISTS (SELECT 1 FROM permission_releases r WHERE r.tenant_id = t.id AND r.permission = e.key)
   ORDER BY e.key`;

/**
 * Permissions held in a tenant: first seen after the tenant was created and not released yet, with the time first seen.
 * @bizcity-role GRD DAT
 */
export async function heldPermissions(conn: Db, tenantId: string): Promise<Map<string, Date>> {
  return new Map((await heldSql(sql`${tenantId}::bigint`).execute(conn)).rows.map((r) => [r.permission, new Date(r.since)]));
}

/**
 * Same as `heldPermissions`, for the tenant of a user.
 * @bizcity-role GRD DAT
 */
export async function heldPermissionsOfUser(conn: Db, userId: string): Promise<string[]> {
  return (await heldSql(sql`(SELECT u.tenant_id FROM users u WHERE u.id = ${userId}::bigint)`).execute(conn)).rows.map((r) => r.permission);
}
