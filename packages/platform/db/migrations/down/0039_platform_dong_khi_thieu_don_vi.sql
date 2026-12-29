-- [2026-12-28 08:50 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — lùi 0039: về thân hàm của 0038 (rỗng ⇒ thấy mọi đơn vị, có phạm vi hệ thống).
CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  SELECT current_setting('bizcity.tenant_scope', true) = 'all'
      OR COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, true)
$function$;
COMMENT ON FUNCTION public.bizcity_tenant_visible(bigint) IS 'RLS theo đơn vị: bizcity.tenant_id = đơn vị của dòng; bizcity.tenant_scope = ''all'' (withSystemScope, có lý do) thấy mọi đơn vị (0038, OB-B1).';
