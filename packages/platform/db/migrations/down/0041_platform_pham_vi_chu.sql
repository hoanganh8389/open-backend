-- [2026-12-31 03:26 PM Johnny Chu - Chu Hoàng Anh] OB-L4 ORG-UNITS — quay lui 0041: định danh phạm vi về bigint.
--   Chỉ đảo được khi MỌI giá trị là số dương viết chuẩn (không số 0 đứng đầu, ≤ 18 chữ số): ULID của cây đơn vị catalog (hay '05') không về bigint được mà không mất / trùng.
--   Còn giá trị như vậy (kể cả dòng đã thu hồi — lịch sử gán vai chỉ thêm) ⇒ DỪNG, nêu số dòng; không cắt, không đổi dữ liệu.
DO $$ DECLARE a bigint; t bigint; BEGIN
  SELECT count(*) INTO a FROM user_role_assignments WHERE scope_id IS NOT NULL AND scope_id !~ '^[1-9][0-9]{0,17}$';
  SELECT count(*) INTO t FROM entity_tasks WHERE seat_scope_id IS NOT NULL AND seat_scope_id !~ '^[1-9][0-9]{0,17}$';
  IF a > 0 OR t > 0 THEN
    RAISE EXCEPTION '0041 down: còn % lần gán vai và % việc giao ghế có định danh phạm vi không phải số (ULID của cây đơn vị?) — không đổi về bigint được mà không mất dữ liệu; giữ 0041', a, t;
  END IF;
END $$;
ALTER TABLE entity_tasks DROP CONSTRAINT IF EXISTS entity_tasks_seat_scope_id_chk;
ALTER TABLE entity_tasks ALTER COLUMN seat_scope_id TYPE bigint USING seat_scope_id::bigint;
ALTER TABLE user_role_assignments DROP CONSTRAINT IF EXISTS user_role_assignments_scope_id_chk;
DROP INDEX IF EXISTS user_role_assignments_open_uq;
ALTER TABLE user_role_assignments ALTER COLUMN scope_id TYPE bigint USING scope_id::bigint;
CREATE UNIQUE INDEX IF NOT EXISTS user_role_assignments_open_uq ON user_role_assignments (tenant_id, user_id, COALESCE(role, ''::text), COALESCE(tenant_role_id, (0)::bigint), scope_type, COALESCE(scope_id, (0)::bigint), purpose) WHERE (revoked_at IS NULL);
COMMENT ON COLUMN user_role_assignments.scope_id IS 'branches.id khi branch hoặc org_unit; warehouses.id khi warehouse; NULL khi tenant (0174).';
COMMENT ON COLUMN entity_tasks.seat_scope_id IS NULL;
