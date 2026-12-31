-- [2026-12-31 03:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — định danh phạm vi của lần gán vai và của ghế giao việc là CHỮ (phương án (2)/(a1), chủ duyệt).
-- =============================================================================
-- 0041 user_role_assignments.scope_id, entity_tasks.seat_scope_id: bigint ⇒ text.
--      Cây đơn vị của catalog (cc_org_units, cc_warehouses) khoá bằng ULID chữ; cột bigint không giữ được ⇒ vai theo đơn vị chưa gán được.
--      Giá trị cũ ra đúng chữ (5 ⇒ '5'); khuôn mới ^[A-Za-z0-9_-]{1,64}$ nhận cả id số lẫn ULID.
--      Chỉ mục "một lần gán đang mở" dựng lại với COALESCE(scope_id, ''). Trigger chỉ-thêm (bizcity_user_role_assignments_guard) so NEW/OLD nên không cần sửa.
--   ALTER TYPE viết lại bảng dưới khoá ACCESS EXCLUSIVE: bảng lớn cần giờ bảo trì. Chạy lại vô hại. Quay lui: down/0041 (dừng nếu còn id không phải số).
-- =============================================================================
DROP INDEX IF EXISTS user_role_assignments_open_uq;
ALTER TABLE user_role_assignments ALTER COLUMN scope_id TYPE text USING scope_id::text;
CREATE UNIQUE INDEX IF NOT EXISTS user_role_assignments_open_uq ON user_role_assignments (tenant_id, user_id, COALESCE(role, ''::text), COALESCE(tenant_role_id, (0)::bigint), scope_type, COALESCE(scope_id, ''::text), purpose) WHERE (revoked_at IS NULL);
ALTER TABLE user_role_assignments DROP CONSTRAINT IF EXISTS user_role_assignments_scope_id_chk;
ALTER TABLE user_role_assignments ADD CONSTRAINT user_role_assignments_scope_id_chk CHECK (scope_id IS NULL OR scope_id ~ '^[A-Za-z0-9_-]{1,64}$');
COMMENT ON COLUMN user_role_assignments.scope_id IS 'Định danh chữ của nơi: chi nhánh khi branch, kho khi warehouse, nút cây đơn vị khi org_unit (id số cũ hoặc ULID của catalog); NULL khi tenant (0041).';

ALTER TABLE entity_tasks ALTER COLUMN seat_scope_id TYPE text USING seat_scope_id::text;
ALTER TABLE entity_tasks DROP CONSTRAINT IF EXISTS entity_tasks_seat_scope_id_chk;
ALTER TABLE entity_tasks ADD CONSTRAINT entity_tasks_seat_scope_id_chk CHECK (seat_scope_id IS NULL OR seat_scope_id ~ '^[A-Za-z0-9_-]{1,64}$');
COMMENT ON COLUMN entity_tasks.seat_scope_id IS 'Nơi của ghế nhận việc, cùng khuôn với user_role_assignments.scope_id; NULL khi việc giao cả đơn vị hoặc giao một người (0041).';
