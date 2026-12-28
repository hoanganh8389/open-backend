-- [2026-12-28 06:35 PM Johnny Chu - Chu Hoàng Anh] OB-L2-OB02R4 — bỏ hạn dùng của khoá API; khoá đang có hạn trở thành không hạn.
ALTER TABLE api_keys DROP COLUMN IF EXISTS expires_at;
