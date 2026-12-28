-- [2026-12-28 05:17 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — phạm vi hệ thống tường minh cho RLS (bước 1/2, chưa đổi hành vi).
-- =============================================================================
-- 0038 bizcity_tenant_visible nhận thêm bizcity.tenant_scope = 'all'
--   Đường cần nhìn mọi đơn vị TRƯỚC khi biết đơn vị (dispatcher sự kiện, tra khoá API / vé làm mới / mã một lần, đồng hồ, số đo)
--   gọi withSystemScope(conn, reason, fn) (core/security/system-scope.ts): đặt cục bộ trong giao dịch, có lý do, trả lại ngay sau đó.
--   Bước 1 (tệp này): GIỮ nguyên hành vi cũ — tenant_id rỗng vẫn thấy mọi đơn vị; dòng tenant_id IS NULL (dòng hệ thống) vẫn thấy.
--   Bước 2 (migration sau): rỗng ⇒ không thấy dòng của đơn vị nào (fail-closed, quyết định của chủ 2026-12-28).
-- =============================================================================
CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  SELECT current_setting('bizcity.tenant_scope', true) = 'all'
      OR COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, true)
$function$;
COMMENT ON FUNCTION public.bizcity_tenant_visible(bigint) IS 'RLS theo đơn vị: bizcity.tenant_id = đơn vị của dòng; bizcity.tenant_scope = ''all'' (withSystemScope, có lý do) thấy mọi đơn vị (0038, OB-B1).';
