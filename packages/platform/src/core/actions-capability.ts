// @bizcity-layer P actions
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:59 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-335 host-capabilities-derived — năng lực của phân hệ action khai ở đây, không ở đầu actions.ts (tệp đó còn nợ cũ,
//   chủ chọn A 2026-12-31). Runtime action không có bước khởi tạo: nạp actions.ts là runAction dùng được (giao dịch + Idempotency-Key gửi lặp trả lại kết quả
//   lần đầu). Tệp này nhập runtime đó rồi mới khai, nên không thể khai mà không có runtime; đường cài module (module-lifecycle) đi qua đây để lấy defineAction.
//   Host không nạp phân hệ action thì không khai actions.runtime / actions.idempotency (test host-capabilities-derived).
import { defineAction } from './actions.js';
import { provideCapability } from './capabilities.js';

provideCapability('core/actions', 'actions.runtime', 'actions.idempotency');

export { defineAction };
