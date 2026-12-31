// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:14 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CYCLE C2 — migrationChecksum tách khỏi migrate.ts: migration-safety.ts cần nó mà migrate.ts nhập migration-safety.ts (vòng nạp). Không đổi hành vi; migrate.ts xuất lại
// [2026-12-03 09:05 PM Johnny Chu - Chu Hoàng Anh] TE-1 (TE-AT-23) — dấu vân tệp migration: nội dung chuẩn hoá xuống dòng (L-46: CRLF / LF không phải "sửa")
import { createHash } from 'node:crypto';

/**
 * sha256 (hex) của nội dung migration, CRLF ⇒ LF trước khi băm.
 * @bizcity-role DAT FND
 */
export function migrationChecksum(sqlText: string): string {
  return createHash('sha256').update(sqlText.replace(/\r\n/g, '\n')).digest('hex');
}
