-- [2026-12-29 03:27 AM Johnny Chu - Chu Hoàng Anh] OB-L0 — chỉ cho test: app thật được cấp quyền vai ứng dụng qua `bizcity migrate apply` (APP_RUNTIME_ROLE, quyền mặc định, runtime-role.ts), không viết tay; tách khỏi 0001_golden.sql để không tính vào số dòng golden (scoreboard-dx)
GRANT SELECT, INSERT, UPDATE ON golden_nhom_khach TO oc_app;
