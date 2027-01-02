# docs/silk

<!-- [2027-01-01 07:32 PM Johnny Chu - Chu Hoàng Anh] OB-L5 ONE-SILK-GATE — chỗ của tri thức nghiệp vụ (Business / Trust Silk) và biên nhận intake của app -->

Tri thức nghiệp vụ của app (Silk) và biên nhận làm việc nằm ở đây, trong Git:

- `docs/silk/<nhóm>.<tên>.silk.md` — một sợi: ý định, quy tắc, nguồn trong mã. Tạo / sửa bằng `bizcity tool run silk.new` / `silk.evolve`, không viết tay.
- `docs/silk/intake/<mã việc>.json` — biên nhận mở việc (`bizcity tool run intake.start`), commit **trước** commit mã đầu tiên.
- `docs/silk/intake/<mã việc>.close.json` — biên nhận đóng việc (`bizcity tool run intake.close`), khi việc được chia cho agent con.

Kiểm trước khi mở PR: `bizcity tool run silk.check`, `bizcity tool run silk.gate`; có việc con thì thêm `bizcity tool run silk.lanes --base origin/main`. Hướng dẫn đủ: khối chung trong `AGENTS.md`.
