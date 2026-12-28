-- [2026-12-28 08:50 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — RLS đóng khi chưa biết đơn vị (bước 2/2, quyết định của chủ 2026-12-28).
-- =============================================================================
-- 0039 bizcity_tenant_visible: bizcity.tenant_id rỗng ⇒ KHÔNG thấy dòng của đơn vị nào (fail-closed)
--   Trước (0001…0038): rỗng ⇒ thấy mọi đơn vị (fail-open) — mọi câu chạy ngoài yêu cầu mà quên gắn đơn vị đọc / ghi chéo đơn vị được.
--   Ngoại lệ tường minh, chỉ hai:
--     · dòng hệ thống (tenant_id IS NULL) — vẫn thấy như cũ;
--     · bizcity.tenant_scope = 'all' — chỉ qua withSystemScope (core/security/system-scope.ts), có lý do thuộc tập đóng (0038).
--   Đường đã biết đơn vị mà chạy ngoài yêu cầu gắn đơn vị đó bằng withKnownTenant (core/security/tenant-bind.ts), không mở phạm vi hệ thống.
--   Vai trò chủ CSDL / superuser bỏ qua RLS như cũ (migration, sao lưu).
-- [2026-12-28 10:25 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — luôn trả boolean thật: phiên mới chưa từng đặt bizcity.tenant_scope ⇒ current_setting(…, true) là NULL;
--   không COALESCE thì thân ra NULL (RLS vẫn chặn nhưng hợp đồng hàm + tự kiểm readiness / doctor vỡ). Mọi so sánh current_setting đều COALESCE(…, false).
-- =============================================================================
CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  SELECT COALESCE(current_setting('bizcity.tenant_scope', true) = 'all', false)
      OR row_tenant IS NULL
      OR COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, false)
$function$;
COMMENT ON FUNCTION public.bizcity_tenant_visible(bigint) IS 'RLS theo đơn vị, đóng khi thiếu đơn vị: bizcity.tenant_id = đơn vị của dòng; dòng hệ thống (tenant_id NULL) luôn thấy; bizcity.tenant_scope = ''all'' (withSystemScope, có lý do) thấy mọi đơn vị (0039, OB-B1).';
