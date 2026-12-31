// @bizcity-layer S server
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 05:09 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS #1350 — cây đơn vị qua mặt tiền server (`@bizcity/server/org-units`): app chỉ import server + module-sdk
//   (UAR-AT-01) mà vẫn có cây đơn vị của catalog: action catalog.org-unit.*, migration của phần organization (và kho nếu chọn), cổng MASTERDATA + kiểm phạm vi gán vai.
//   @bizcity/catalog vẫn là gói riêng tư của repo; tệp này chỉ đưa phần organization ra ngoài, không đụng index của server.
import { catalogModule } from '@bizcity/catalog';

/**
 * What an app adds to `createServer` to get the unit tree: `actions` (pass as `createServer({ actions })`) and `migrations` (append to the app's migration sources,
 * the same list `migrate` uses). Calling `orgUnits` also provides the `masterdata` port from the tree and checks role scope ids, unless the app already provides the port.
 * @bizcity-role RNT CTR
 */
export interface OrgUnits { actions: readonly unknown[]; migrations: { name: string; dir: string }[] }

/**
 * The common catalog's organization part (legal entity → branch → department), and its warehouses with `warehouses: true`.
 * `instance` names this installation in the data-authority record; without it `BIZCITY_INSTANCE` is used, and neither throws.
 * @bizcity-role RNT CTR
 */
export function orgUnits(opts: { instance?: string; warehouses?: boolean } = {}): OrgUnits {
  const c = catalogModule({ ...(opts.instance !== undefined ? { instance: opts.instance } : {}), parts: opts.warehouses ? ['organization', 'warehouse'] : ['organization'] });
  return { actions: c.module.actions ?? [], migrations: c.sources.map((s) => ({ name: s.name, dir: s.dir })) };
}
