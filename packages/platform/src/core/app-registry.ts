// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE C5 — sổ manifest app ngoài tiến trình (chuyển nguyên văn từ apps.ts): không nhập gì của lõi, để auth.ts đọc được mà không kéo apps.ts
//   (apps.ts nhập peer-delivery / events). Chỉ apps.ts (registerAppManifests) ghi vào sổ.

/**
 * Manifest of an embedded app (`bizcity_module@1`, kind `app`): identity, label, requested key scopes, optional webhook URL and subscribed event types.
 * @bizcity-role CTR INT
 */
export interface AppManifest {
  contract: 'bizcity_module@1';
  id: string;
  key: string;
  kind: 'app';
  version: string;
  label: string;
  description: string;
  app: { scopes?: string[]; webhook?: { url: string } };
  events?: { subscribes?: { type: string; version: number }[] };
  ui?: { origin?: string; entry?: string; icon?: string; color?: string; order?: number };
  [field: string]: unknown;
}

/** Sổ manifest app của tiến trình; chỉ `registerAppManifests` (apps.ts) ghi. */
export const appManifestRegistry = new Map<string, AppManifest>();
/**
 * Return all registered app manifests as an array.
 * @bizcity-role INT RNT
 */
export const listAppManifests = (): AppManifest[] => [...appManifestRegistry.values()];
/**
 * Return the registered app manifest for `key`, or `undefined` if no such app is registered.
 * @bizcity-role INT RNT
 */
export const getAppManifest = (key: string): AppManifest | undefined => appManifestRegistry.get(key);
