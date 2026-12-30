-- [2026-12-29 10:58 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A4 (ADR-0028) — quay lui KHÔNG được mở quyền: bản mã cũ không biết quyền đang bị giữ, nên cấp ngay cho các vai mặc định.
--   Còn quyền đang giữ ở đơn vị nào ⇒ DỪNG, nêu quyền. Người vận hành mở quyền đó hoặc thêm luật Cấm trước, rồi mới quay lui.
DO $$ DECLARE v text; BEGIN
  SELECT string_agg(DISTINCT e.key, ', ') INTO v
    FROM module_registry m CROSS JOIN LATERAL jsonb_each_text(m.permissions_seen) e JOIN tenants t ON e.value::timestamptz >= t.created_at
   WHERE NOT EXISTS (SELECT 1 FROM permission_releases r WHERE r.tenant_id = t.id AND r.permission = e.key);
  IF v IS NOT NULL THEN RAISE EXCEPTION '0040 down: quay lui sẽ cấp các quyền đang chờ duyệt: % — mở (core.roles.release-permission) hoặc Cấm trước', v; END IF;
END $$;
DROP TABLE IF EXISTS permission_releases;
ALTER TABLE module_registry DROP CONSTRAINT IF EXISTS module_registry_permissions_seen_chk;
ALTER TABLE module_registry DROP COLUMN IF EXISTS permissions_seen;
