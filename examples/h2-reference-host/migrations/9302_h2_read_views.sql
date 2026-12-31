-- [2026-12-31 05:47 PM Johnny Chu - Chu Hoàng Anh] APR100 C1 — khung nhìn bizcity_read mà module nhân sự khai đọc, dựng trên danh mục mẫu h2_masterdata của H2.
--   security_invoker: RLS theo đơn vị của bảng gốc vẫn áp cho vai của module. Host này không có khung nhìn sổ cái (ledger_entries, ledger_lines).
ALTER TABLE h2_masterdata DROP CONSTRAINT IF EXISTS h2_masterdata_kind_check;
ALTER TABLE h2_masterdata ADD CONSTRAINT h2_masterdata_kind_check CHECK (kind IN ('partner', 'product', 'branch', 'employee'));

CREATE SCHEMA IF NOT EXISTS bizcity_read;
CREATE OR REPLACE VIEW bizcity_read.branches WITH (security_invoker = true) AS
SELECT tenant_id, code, name, active AS is_active FROM public.h2_masterdata WHERE kind = 'branch';
CREATE OR REPLACE VIEW bizcity_read.partners WITH (security_invoker = true) AS
SELECT tenant_id, code, name, tax_code, active AS is_active FROM public.h2_masterdata WHERE kind = 'partner';
CREATE OR REPLACE VIEW bizcity_read.dimensions WITH (security_invoker = true) AS
SELECT tenant_id, kind, code, name, active AS is_active FROM public.h2_masterdata WHERE kind = 'employee';
