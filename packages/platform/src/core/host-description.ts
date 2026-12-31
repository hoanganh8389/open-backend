// @bizcity-layer P module-sdk
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 06:47 PM Johnny Chu - Chu Hoàng Anh] CER-A4 — mô tả host DẪN XUẤT lúc chạy (chủ chốt 2026-12-28: lane T sở hữu, không có danh sách viết tay):
//   năng lực + cổng = cổng đã đăng ký thật (providePort), thư viện = thư viện đã nạp và qua kiểm băm (libraryPins). Một hàm cho CLI (`bizcity module install`)
//   và đường cài của Runner (@bizcity/server installModules) — để kiểm F3 / F4 / F5 của CER-A2 thật sự chạy.
import { listPorts } from './ports.js';
import { listCapabilities } from './capabilities.js';
import { libraryPins } from './libraries/index.js';
import type { PlanHost } from './module-plan.js';

/**
 * What this host really provides, derived from what is registered at the moment of the call — never a hand-kept list:
 * `ports` are the registered port names (`providePort`); `capabilities` are those port names plus the core-native capabilities each loaded core
 * subsystem registered (`provideCapability`, core/capabilities.ts); `libraries` the loaded libraries that passed their content-hash check
 * (`libraryPins`). Pass it to `planModules` / `installModules` as `host`. Modules being installed together still satisfy each other through their
 * manifests' `ports.provides` (the plan counts those itself).
 * @bizcity-role RNT POL
 */
export function hostDescription(): PlanHost {
  const ports = listPorts();
  // [2026-12-31 02:40 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-335 host-capabilities-derived — trước: capabilities = tên cổng ⇒ mười năng lực lõi tự cấp (data.tenant-tx … notify.inapp) bị báo thiếu trên manifest nhan-su thật
  return { capabilities: [...new Set([...listCapabilities(), ...ports])], ports, libraries: libraryPins() };
}
