-- [2026-12-29 10:58 PM Johnny Chu - Chu Hoàng Anh] AUTHZ-A4 (ADR-0028) — quyền mới của module bắt đầu "chưa cấp" (chủ duyệt 2026-12-29).
-- =============================================================================
-- 0040 module_registry.permissions_seen: quyền module đã khai và lúc bản cài thấy lần đầu.
--        NULL = chưa ghi bao giờ (bản cài có từ trước 0040, hoặc app tự ghi sổ) ⇒ giữ hành vi cũ.
--        {"<quyền>": "<thời điểm>"} = thấy từ lúc đó; {"<quyền>": null} = đã có từ trước 0040 (mốc nền), không bị giữ.
--      permission_releases: đơn vị đã mở quyền mới cho các vai mặc định của nó. Ghi một dòng tăng tenants.authz_version ⇒ đệm quyền bỏ ngay.
--   Không ghi / sửa quyền nào đang có. Quay lui: down/0040 — xem cảnh báo trong tệp đó.
-- =============================================================================
ALTER TABLE module_registry ADD COLUMN IF NOT EXISTS permissions_seen jsonb;
ALTER TABLE module_registry DROP CONSTRAINT IF EXISTS module_registry_permissions_seen_chk;
ALTER TABLE module_registry ADD CONSTRAINT module_registry_permissions_seen_chk CHECK (permissions_seen IS NULL OR jsonb_typeof(permissions_seen) = 'object');
COMMENT ON COLUMN module_registry.permissions_seen IS 'Quyền module đã khai → lúc thấy lần đầu; giá trị null = có từ trước 0040; cả cột NULL = chưa ghi (0040, ADR-0028).';

CREATE TABLE IF NOT EXISTS permission_releases (
  tenant_id   bigint NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
  permission  text NOT NULL CHECK (permission ~ '^[a-z][a-z0-9-]*:[a-z][a-z0-9-]*$'),
  released_by text NOT NULL,
  released_at timestamptz NOT NULL DEFAULT now(),
  reason      text NOT NULL CHECK (length(reason) BETWEEN 3 AND 500),
  PRIMARY KEY (tenant_id, permission)
);
COMMENT ON TABLE permission_releases IS 'Quyền mới của module mà đơn vị đã mở cho các vai mặc định (0040, ADR-0028).';
ALTER TABLE permission_releases ENABLE ROW LEVEL SECURITY;
ALTER TABLE permission_releases FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS tenant_isolation ON permission_releases;
CREATE POLICY tenant_isolation ON permission_releases USING (bizcity_tenant_visible(tenant_id)) WITH CHECK (bizcity_tenant_visible(tenant_id));
DROP TRIGGER IF EXISTS permission_releases_authz_version ON permission_releases;
CREATE TRIGGER permission_releases_authz_version AFTER INSERT OR UPDATE ON permission_releases FOR EACH ROW EXECUTE FUNCTION bizcity_bump_authz_version();
