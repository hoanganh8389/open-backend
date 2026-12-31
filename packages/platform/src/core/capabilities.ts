// @bizcity-layer P module-sdk
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 02:39 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-335 host-capabilities-derived — sổ năng lực của lõi (chủ chốt 2026-12-28: dẫn xuất, không danh sách viết tay):
//   mỗi phân hệ lõi tự khai năng lực nó cấp khi nạp (provideCapability ở đầu tệp của chính nó); hostDescription đọc sổ này. Không còn ai giữ một danh sách
//   như CORE của cer-a2-plan-checks. Năng lực của cổng (ledger.*, …) vẫn đến từ providePort — sổ này chỉ cho thứ lõi tự làm.
/**
 * Core-native capabilities: each core subsystem registers the capability ids it provides when its module loads, next to the code that implements them.
 * `hostDescription()` reads this registry, so a host reports exactly what its loaded core provides. Capabilities that come from an app's port
 * (`ledger.*`, …) are not registered here — they follow `providePort`.
 */
const provided = new Map<string, string>();

/**
 * Register capability ids provided by the core subsystem `by` (e.g. `core/events`). Registering the same id again keeps the first provider.
 * @bizcity-role RNT INT
 */
export function provideCapability(by: string, ...ids: string[]): void {
  for (const id of ids) if (!provided.has(id)) provided.set(id, by);
}

/**
 * Capability ids registered by the loaded core subsystems, sorted.
 * @bizcity-role RNT
 */
export function listCapabilities(): string[] {
  return [...provided.keys()].sort();
}
