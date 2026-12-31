// @bizcity-layer P contracts
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:06 PM Johnny Chu - Chu Hoàng Anh] APR100-B2 (PHASE-009 doc 63, F6; ADR-0001 D5) — cổng danh mục nhân viên: module (Nhân sự) đọc / tạo / đổi tên / đổi trạng thái
//   MỘT mã nhân viên qua chủ danh mục, thay route REST riêng của host. Không xoá, không đổi mã, không chạm trường khác của chủ.
import type { ContractPortKey } from './cer-purchase.js';

/**
 * One employee code in the owner's master list: stable code, display name, in use or not.
 * @bizcity-role CTR INT
 */
export interface EmployeeMasterRecord { code: string; name: string; active: boolean }
/**
 * What a caller may change on an employee code. A new code needs `name`; `active` defaults to `true` for a new code. A field left out keeps its value.
 * @bizcity-role CTR INT
 */
export interface EmployeeMasterChange { code: string; name?: string; active?: boolean }
/**
 * Result of `save`: the record after the call, and whether it was created, updated, or already as asked (`unchanged`, nothing written).
 * @bizcity-role CTR INT
 */
export interface EmployeeMasterSaved { record: EmployeeMasterRecord; outcome: 'created' | 'updated' | 'unchanged' }
/**
 * Port `masterdata.employee`: the owner of master data lets a module read, create, rename, or activate / deactivate one employee code, in the calling
 * action's transaction and tenant. There is no delete and no code change; every other field the owner keeps on the record is left as it is.
 * @bizcity-role CTR INT GRD
 */
export interface MasterdataEmployeePort {
  /** `null` for an unknown code. */
  get(code: string): Promise<EmployeeMasterRecord | null>;
  save(change: EmployeeMasterChange): Promise<EmployeeMasterSaved>;
}
/**
 * Port key of `masterdata.employee` (provided by the host that owns master data).
 * @bizcity-role CTR INT
 */
export const MASTERDATA_EMPLOYEE_PORT: ContractPortKey<'masterdata.employee', MasterdataEmployeePort> = Object.freeze({ name: 'masterdata.employee' });
