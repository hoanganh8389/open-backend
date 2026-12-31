// @bizcity-layer P module-sdk
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:59 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-336 lean — readViewProblems tách khỏi module-plan.ts (tệp đó còn nợ cũ chưa vào sổ; không đổi hành vi)
import { degradationMode, type DegradedModule, type PlannableModule } from './module-plan.js';

// [2026-12-31 02:40 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-336 host-capabilities-derived — suy giảm khung nhìn đọc TỪNG khung nhìn (trước: một khoá data.read-views cho tất cả ⇒ host thiếu
//   bizcity_read.ledger_* từ chối nhan-su dù ledger.* đã khai suy giảm). Thứ tự: khoá của chính khung nhìn → năng lực cấp khung nhìn đó → data.read-views (như cũ).
//   Khung nhìn sổ cái do bên cấp cổng sổ đưa ra (đọc nó là một lần ledger.query); bảng này sẽ chuyển vào hợp đồng khung nhìn đọc của lõi khi hợp đồng được duyệt.
const READ_VIEW_CAPABILITY: Readonly<Record<string, string>> = { 'bizcity_read.ledger_entries': 'ledger.query', 'bizcity_read.ledger_lines': 'ledger.query' };
/**
 * Judge each read view a module declared but the target database lacks: degraded when the manifest's `degradation` names the view itself, the capability
 * that provides it (ledger views ⇒ `ledger.query`) or the blanket `data.read-views`; otherwise an error (READ_VIEW_MISSING).
 * @bizcity-role RNT GRD
 */
export function readViewProblems(m: PlannableModule, missingViews: readonly string[]): { errors: string[]; degraded: DegradedModule['reasons'] } {
  const errors: string[] = []; const degraded: DegradedModule['reasons'] = []; const blanket: string[] = [];
  for (const v of missingViews) {
    const cap = READ_VIEW_CAPABILITY[v];
    const mode = degradationMode(m, v) ?? (cap ? degradationMode(m, cap) : undefined);
    if (mode) degraded.push({ need: v, mode, why: `khung nhìn đọc không có trên CSDL đích: ${v}${degradationMode(m, v) ? '' : ` (suy giảm theo ${cap})`}` });
    else blanket.push(v);
  }
  if (blanket.length) {
    const mode = degradationMode(m, 'data.read-views');
    if (mode) degraded.push({ need: 'data.read-views', mode, why: `khung nhìn đọc không có trên CSDL đích: ${blanket.join(', ')}` });
    else errors.push(`khung nhìn đọc khai mà CSDL đích không có: ${blanket.join(', ')} — host phải cấp (migration của host / adapter) (READ_VIEW_MISSING)`);
  }
  return { errors, degraded };
}
