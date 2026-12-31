// @bizcity-layer U web-shell
// SINH TỰ ĐỘNG — không sửa tay. Nguồn: @bizcity/contracts ERROR_CATALOG + ERROR_STEPS. Sinh lại: node tools/kiem-ma-tra-cuu.mjs --write
// (S006-I6-MTC: web-shell không phụ thuộc @bizcity/contracts; cổng kiem:truoc-merge chạy tools/kiem-ma-tra-cuu.mjs để bảng và hàm không lệch.)
/**
 * Per error code of the core catalog: whether it is a technical error (`kt`, category server / platform) and its default message.
 * @bizcity-role CTR TRS
 */
export const MA_LOI: Readonly<Record<string, { kt: boolean; cau: string }>> = {
  CAPABILITY_MISSING: { kt: true, cau: "Core chưa có năng lực mà module cần" },
  CONFLICT: { kt: false, cau: "Thao tác xung đột với trạng thái hiện tại của dữ liệu" },
  FORBIDDEN: { kt: false, cau: "Bạn không có quyền truy cập chức năng này" },
  GATEWAY_UNAVAILABLE: { kt: true, cau: "Không kết nối được máy chủ phần mềm" },
  IDEMPOTENCY_CONFLICT: { kt: false, cau: "Idempotency-Key đã dùng cho yêu cầu có nội dung khác" },
  INTERNAL_ERROR: { kt: true, cau: "Lỗi hệ thống" },
  MODULE_DISABLED: { kt: true, cau: "Phân hệ chưa bật cho đơn vị" },
  NOT_FOUND: { kt: false, cau: "Không tìm thấy dữ liệu" },
  NOT_READY: { kt: true, cau: "Hệ thống chưa sẵn sàng" },
  PERIOD_LOCKED: { kt: false, cau: "Kỳ kế toán đã khoá" },
  POSTING_FAILED: { kt: false, cau: "Chưa định khoản được chứng từ" },
  RATE_LIMITED: { kt: true, cau: "Gọi quá nhiều lần" },
  UNAUTHORIZED: { kt: false, cau: "Chưa đăng nhập hoặc phiên đã hết hạn" },
  UNBALANCED_ENTRY: { kt: false, cau: "Bút toán không cân Nợ = Có" },
  VALIDATION_ERROR: { kt: false, cau: "Dữ liệu gửi lên không hợp lệ" },
};
/**
 * Steps of the posting path an error can name (`details.context.step`).
 * @bizcity-role CTR TRS
 */
export const BUOC_LOI: readonly string[] = ["intake","posting-rules","ledger-validate","ledger-insert","period-check","db-trigger"];
