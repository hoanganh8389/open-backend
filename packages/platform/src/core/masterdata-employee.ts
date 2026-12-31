// @bizcity-layer P core/ports
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 01:06 PM Johnny Chu - Chu Hoàng Anh] APR100-B2 — luật chung của cổng masterdata.employee đặt MỘT chỗ ở lõi: host chỉ cấp hai câu đọc / ghi của bảng mình (lõi không có bảng danh mục, ADR-0001 D2).
import { MASTERDATA_EMPLOYEE_PORT, type EmployeeMasterChange, type EmployeeMasterRecord, type MasterdataEmployeePort } from '@bizcity/contracts';
import { Errors } from './errors.js';
import { providePort, type PortCall } from './ports.js';

const CODE_MAX = 64;
const NAME_MAX = 255;

/**
 * The two storage calls a host supplies for its own employee table. `write` must touch only name and active state, lock or upsert by (tenant, code), and write the
 * host's audit entry; it runs in `call.tx`, so it is undone together with the calling action.
 * @bizcity-role CTR INT
 */
export interface EmployeeMasterBackend {
  read(call: PortCall, code: string): Promise<EmployeeMasterRecord | null>;
  write(call: PortCall, next: EmployeeMasterRecord, before: EmployeeMasterRecord | null): Promise<void>;
}

function codeOf(raw: unknown): string {
  const code = typeof raw === 'string' ? raw.trim() : '';
  if (!code || code.length > CODE_MAX) throw Errors.validation(`Mã nhân viên phải có 1–${CODE_MAX} ký tự`);
  return code;
}

/** Chỉ action ghi, có người gọi, và người gọi có quyền danh mục của host. */
function assertMaySave(call: PortCall, permission: string): void {
  if (call.effect !== 'write') throw new Error(`Action đọc ${call.actionId} không được ghi danh mục nhân viên (chỉ trong action ghi)`);
  if (!call.auth) throw Errors.unauthorized();
  if (!(call.auth.permissions as ReadonlySet<string>).has(permission)) throw Errors.forbidden(`Cần quyền ${permission} để ghi danh mục nhân viên`);
}

/** Bản ghi sau khi áp thay đổi lên bản đang có; trường không gửi thì giữ. */
function merged(code: string, change: EmployeeMasterChange, before: EmployeeMasterRecord | null): EmployeeMasterRecord {
  const name = change.name === undefined ? before?.name : change.name.trim();
  if (!name || name.length > NAME_MAX) throw Errors.validation(`Tên nhân viên ${code} phải có 1–${NAME_MAX} ký tự`);
  return { code, name, active: change.active ?? before?.active ?? true };
}

/**
 * Build the `masterdata.employee` port for one call. `save` is refused outside a write action, without a signed-in caller, or when the caller lacks
 * `permission` — the module's own permission is never enough to change master data. An unchanged record is not written.
 * @bizcity-role INT GRD
 */
export function employeeMasterPort(backend: EmployeeMasterBackend, permission: string, call: PortCall): MasterdataEmployeePort {
  return {
    get: async (code) => backend.read(call, codeOf(code)),
    save: async (change) => {
      assertMaySave(call, permission);
      const code = codeOf(change.code);
      const before = await backend.read(call, code);
      const next = merged(code, change, before);
      if (before && before.name === next.name && before.active === next.active) return { record: before, outcome: 'unchanged' };
      await backend.write(call, next, before);
      return { record: next, outcome: before ? 'updated' : 'created' };
    },
  };
}

/**
 * Register the host's employee master as `masterdata.employee`. `permission` is the host's own permission for changing master data (for example `catalog:write`).
 * @bizcity-role INT RNT
 */
export function provideEmployeeMaster(backend: EmployeeMasterBackend, permission: string): void {
  providePort(MASTERDATA_EMPLOYEE_PORT, (call) => employeeMasterPort(backend, permission, call));
}
