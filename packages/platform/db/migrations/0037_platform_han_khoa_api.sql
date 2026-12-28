-- [2026-12-28 06:35 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB02R4 — hạn dùng của khoá API (rubric OB02-R4).
-- =============================================================================
-- 0037 api_keys.expires_at
--   core.api-key.create nhận expiresAt (tuỳ chọn, phải ở tương lai). Khoá quá hạn bị từ chối ở cổng xác thực: 401 UNAUTHORIZED,
--   details.reason = AUTH_API_KEY_EXPIRED (mã ổn định). Danh sách khoá hiện hạn + đã hết hạn chưa; thu hồi vẫn như cũ.
--   NULL = không hạn (như trước). Chỉ thêm cột (IF NOT EXISTS), không đổi dữ liệu cũ.
-- =============================================================================
ALTER TABLE api_keys ADD COLUMN IF NOT EXISTS expires_at timestamptz;
COMMENT ON COLUMN api_keys.expires_at IS 'Hạn dùng của khoá (0037); quá hạn ⇒ 401 AUTH_API_KEY_EXPIRED. NULL = không hạn.';
