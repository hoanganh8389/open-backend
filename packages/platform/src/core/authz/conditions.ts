// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer P permissions
// [2026-12-31 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE C3 — kiểm điều kiện đã lưu của một luật — chuyển nguyên văn từ store.ts, không đổi hành vi
import { AUTHZ_CONDITION_KEYS, type AuthzConditions } from './types.js';

// [2026-12-29 02:36 AM Johnny Chu - Chu Hoàng Anh] OB03-R2-COND — điều kiện của luật đọc từ CSDL: kiểm khuôn AuthzConditions; sai ⇒ luật Cho không cấp gì (đóng), không bỏ qua
const NUM_KEYS = ['edit_window_days', 'amount_max', 'view_window_days'] as const;
/**
 * Validate the stored conditions of one rule against `AuthzConditions`: an object with known keys only, non-negative integer windows
 * (or null), a known creator scope. Returns the conditions (undefined for `{}`) or the reason they are refused.
 * @bizcity-role GRD
 */
export function parseRuleConditions(raw: unknown): { ok: true; conditions?: AuthzConditions } | { ok: false; why: string } {
  if (raw == null) return { ok: true };
  if (typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, why: 'không phải đối tượng' };
  const o = raw as Record<string, unknown>;
  const keys = Object.keys(o);
  if (!keys.length) return { ok: true };
  const unknownKey = keys.find((k) => !(AUTHZ_CONDITION_KEYS as readonly string[]).includes(k));
  if (unknownKey) return { ok: false, why: `khoá lạ "${unknownKey}"` };
  for (const k of NUM_KEYS) {
    const v = o[k];
    if (v !== undefined && v !== null && !(typeof v === 'number' && Number.isInteger(v) && v >= 0)) return { ok: false, why: `${k} phải là số nguyên ≥ 0 hoặc null` };
  }
  if (o.creator !== undefined && !['self', 'branch', 'all'].includes(o.creator as string)) return { ok: false, why: 'creator phải là self / branch / all' };
  if (o.step_up_minutes !== undefined && !(typeof o.step_up_minutes === 'number' && Number.isInteger(o.step_up_minutes) && o.step_up_minutes > 0)) return { ok: false, why: 'step_up_minutes phải là số nguyên > 0' };
  return { ok: true, conditions: o as AuthzConditions };
}
