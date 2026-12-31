-- [2026-12-31 03:12 PM Johnny Chu - Chu Hoàng Anh] OB-L3 H1 (L-331) — back to 0039: any login that sets bizcity.tenant_scope = 'all' sees every tenant again.
--   The role named by bizcity_system_role() is kept (logins may still be members); drop it by hand when nothing needs it.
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
DROP FUNCTION IF EXISTS public.bizcity_system_role();
