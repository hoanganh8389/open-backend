-- [2026-12-28 05:17 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — trả bizcity_tenant_visible về bản 0001 (không nhận bizcity.tenant_scope).
CREATE OR REPLACE FUNCTION public.bizcity_tenant_visible(row_tenant bigint)
 RETURNS boolean
 LANGUAGE sql
 STABLE PARALLEL SAFE
AS $function$
  SELECT COALESCE(NULLIF(current_setting('bizcity.tenant_id', true), '')::bigint = row_tenant, true)
$function$;
COMMENT ON FUNCTION public.bizcity_tenant_visible(bigint) IS NULL;
