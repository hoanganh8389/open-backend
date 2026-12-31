// @bizcity-layer P module-sdk
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 03:38 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — cây đơn vị của catalog cấp cổng MASTERDATA cho lõi (phương án (2), chủ duyệt):
//   - orgUnit: đường dẫn MÃ từ gốc nối bằng \ (ORG_PATH_SEP), chi nhánh trong cây con (gồm chính nút nếu là chi nhánh), mọi nút trong cây con (unitIds) để lọc danh sách;
//   - branch: nút loại chi nhánh ⇒ mã + đường dẫn; warehouse (khi chọn module con kho): kho ⇒ chi nhánh của nó.
//   Đọc trong giao dịch của người gọi (RLS + tenant_id): đơn vị khác không lộ; id lạ không có khoá ⇒ lõi đóng. Đọc lỗi ⇒ ném (không trả cây rỗng).
//   Nút đã lưu trữ vẫn có (lần gán cũ / dòng đã đặt ở nút đó không đổi nghĩa). Kiểm phạm vi của core.roles.assign hỏi qua cổng đang lắp.
import { sql, type Kysely } from 'kysely';
import { MASTERDATA, masterdataFor, type MasterdataPort, type OrgScopeIds, type OrgScopeInfo } from '@bizcity/platform/core/masterdata-port';
import { hasPort, providePort, type PortCall } from '@bizcity/platform/core/ports';
import { registerRoleScopeCheck, type RoleScopeCheck } from '@bizcity/platform/core/role-actions';
import type { Db } from '@bizcity/platform/db/client';

const MAX_DEPTH = 16;
const any = (tx: unknown) => tx as Kysely<any>;
type Up = { id: string; kind: string; code: string; path: string };
type Down = { start: string; id: string; kind: string; code: string };

/** Mã + đường dẫn mã từ gốc của từng nút có thật trong `ids`. */
async function pathsOf(tx: unknown, tenantId: string, ids: readonly string[]): Promise<Map<string, Up>> {
  if (!ids.length) return new Map();
  const { rows } = await sql<Up>`WITH RECURSIVE up AS (
      SELECT id AS start, parent_id, code::text AS path, 0 AS depth FROM cc_org_units WHERE tenant_id = ${tenantId} AND id = ANY(${[...ids]}::text[])
      UNION ALL SELECT up.start, p.parent_id, p.code || chr(92) || up.path, up.depth + 1 FROM up JOIN cc_org_units p ON p.tenant_id = ${tenantId} AND p.id = up.parent_id WHERE up.depth < ${MAX_DEPTH})
    SELECT s.id, s.kind, s.code, up.path FROM up JOIN cc_org_units s ON s.tenant_id = ${tenantId} AND s.id = up.start WHERE up.parent_id IS NULL`.execute(any(tx));
  return new Map(rows.map((r) => [r.id, r]));
}
/** Mọi nút trong cây con của từng nút (gồm chính nó), theo id. */
async function subtreesOf(tx: unknown, tenantId: string, ids: readonly string[]): Promise<Map<string, Down[]>> {
  if (!ids.length) return new Map();
  const { rows } = await sql<Down>`WITH RECURSIVE down AS (
      SELECT id AS start, id, kind, code, 0 AS depth FROM cc_org_units WHERE tenant_id = ${tenantId} AND id = ANY(${[...ids]}::text[])
      UNION ALL SELECT d.start, c.id, c.kind, c.code, d.depth + 1 FROM down d JOIN cc_org_units c ON c.tenant_id = ${tenantId} AND c.parent_id = d.id WHERE d.depth < ${MAX_DEPTH})
    SELECT start, id, kind, code FROM down ORDER BY start, id`.execute(any(tx));
  const out = new Map<string, Down[]>();
  for (const r of rows) out.set(r.start, [...(out.get(r.start) ?? []), r]);
  return out;
}
/** Kho ⇒ chi nhánh (id + mã) của nó. */
async function warehousesOf(tx: unknown, tenantId: string, ids: readonly string[]): Promise<OrgScopeInfo['warehouse']> {
  if (!ids.length) return {};
  const { rows } = await sql<{ id: string; branch_id: string; code: string }>`SELECT w.id, w.org_unit_id AS branch_id, o.code FROM cc_warehouses w
      JOIN cc_org_units o ON o.tenant_id = w.tenant_id AND o.id = w.org_unit_id WHERE w.tenant_id = ${tenantId} AND w.id = ANY(${[...ids]}::text[])`.execute(any(tx));
  return Object.fromEntries(rows.map((r) => [r.id, { branchId: r.branch_id, branchCode: r.code }]));
}

let withWarehouses = false;
/** Thông tin phạm vi của các id hỏi, chỉ id có thật ở đơn vị `tenantId`. */
export async function catalogOrgScopes(tx: unknown, tenantId: string, ids: OrgScopeIds): Promise<OrgScopeInfo> {
  const [paths, subs, warehouse] = await Promise.all([pathsOf(tx, tenantId, [...new Set([...ids.branch, ...ids.orgUnit])]), subtreesOf(tx, tenantId, ids.orgUnit),
    withWarehouses ? warehousesOf(tx, tenantId, ids.warehouse) : Promise.resolve({})]);
  const branch = Object.fromEntries(ids.branch.map((id) => paths.get(id)).filter((u): u is Up => u?.kind === 'branch').map((u) => [u.id, { code: u.code, path: u.path }]));
  const orgUnit = Object.fromEntries(ids.orgUnit.filter((id) => paths.has(id)).map((id) => {
    const u = paths.get(id)!, sub = subs.get(id) ?? [], br = sub.filter((x) => x.kind === 'branch');
    return [id, { code: u.code, path: u.path, branchIds: br.map((x) => x.id), branchCodes: br.map((x) => x.code), unitIds: sub.map((x) => x.id) }];
  }));
  return { branch, warehouse, orgUnit };
}

const KEY_OF = { branch: 'branch', warehouse: 'warehouse', org_unit: 'orgUnit' } as const;
/** core.roles.assign: nơi phải có thật ở đơn vị (hỏi cổng MASTERDATA đang lắp; chưa lắp ⇒ từ chối). */
const scopeExists: RoleScopeCheck = async (tx, tenantId, type, id) => {
  const md = masterdataFor(tx, tenantId, 'core.roles.assign');
  if (!md) return false;
  const key = KEY_OF[type];
  const info = await md.orgScopes({ branch: [], warehouse: [], orgUnit: [], [key]: [id] });
  return !!info[key][id];
};
const OURS = Symbol('catalog.org-scopes');
const make = (c: PortCall): MasterdataPort => Object.assign({ orgScopes: (ids: OrgScopeIds) => catalogOrgScopes(c.tx as Db, c.tenantId, ids) }, { [OURS]: true });
/** Nhà cấp MASTERDATA đang lắp là của catalog (đánh dấu trên đối tượng nó dựng; không chạm CSDL). */
const ours = (): boolean => !!(masterdataFor(undefined as unknown as Db, '0', 'catalog.org-scopes') as Record<symbol, unknown> | undefined)?.[OURS];
/**
 * Lắp cổng MASTERDATA + bộ kiểm phạm vi của core.roles.assign từ cây đơn vị catalog. App đã lắp nhà cấp MASTERDATA riêng ⇒ giữ của app, không lắp gì (trả false).
 * @bizcity-role INT GRD
 */
export function provideCatalogOrgScopes(opts: { warehouses: boolean }): boolean {
  if (hasPort(MASTERDATA) && !ours()) return false;
  withWarehouses = opts.warehouses;
  providePort(MASTERDATA, make);
  registerRoleScopeCheck(scopeExists);
  return true;
}
