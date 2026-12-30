// [2026-12-31 02:34 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16.retry (L-313): phán quyết của item-perf (2) tách ra thành hàm thuần để thử được không cần CSDL.
//   Một lần đo đỏ khi: trung vị ≥ 1000 ms · không đọc được thống kê dòng · số dòng đọc mỗi lần gọi ×≥ 2 (50 lần đầu → 50 lần cuối).
//   Lần đo 1 đỏ ⇒ đo lại MỘT lần; chỉ chặn khi lần 2 cũng đỏ. Lần 2 chạy trên bảng đã có dữ liệu của lần 1 nên tỉ lệ ×2 bị pha loãng
//   (đo thật, cấy quét cả bảng: lần 1 ×4,18, lần 2 chỉ ×1,59) ⇒ lần 2 chặn THÊM trên độ dốc: số dòng đọc thêm mỗi lần gọi trên mỗi lần gọi đã ghi
//   (quét cả bảng ≈ 1; đúng ≈ 0). Độ dốc không phụ thuộc kích thước bảng lúc bắt đầu.
export const AT14 = { medianMs: 1000, rowsGrow: 2, rowsSlope: 0.1 };

/** @param {{ median: number, tFirst: number, tLast: number, span: number }} m  span = số lần gọi giữa đầu hai cửa sổ */
export function judgeAttempt(m, { retry = false } = {}) {
  const fails = [];
  if (!(m.median < AT14.medianMs)) fails.push(`trung vị ${Math.round(m.median)} ms vượt mốc ${AT14.medianMs} ms (máy thử, không phải SLA)`);
  if (!(m.tFirst > 0)) { fails.push('không đọc được thống kê dòng của PostgreSQL (pg_stat_user_tables) — không chứng minh được thì không qua'); return fails; }
  const grow = m.tLast / Math.max(m.tFirst, 1);
  if (!(grow < AT14.rowsGrow)) fails.push(`việc xấu đi theo kích thước: mỗi lần gọi đọc ${m.tFirst.toFixed(1)} → ${m.tLast.toFixed(1)} dòng (×${grow.toFixed(2)}, phải < ${AT14.rowsGrow}×) — thiếu chỉ mục / quét cả bảng?`);
  const slope = rowsSlope(m);
  if (retry && !(slope < AT14.rowsSlope)) fails.push(`lần đo lại: số dòng đọc mỗi lần gọi tăng ${slope.toFixed(3)} trên mỗi lần gọi đã ghi (phải < ${AT14.rowsSlope}) — tỉ lệ bị pha loãng vì bảng đã lớn, độ dốc thì không`);
  return fails;
}

export const rowsSlope = (m) => (m.tLast - m.tFirst) / Math.max(m.span, 1);

/** Gộp các lần đo: [lần 1] hoặc [lần 1, lần 2]. Trả về { retry: cần đo lại?, fails: lỗi chặn cuối (rỗng = qua) } */
export function verdict(attempts) {
  const f1 = judgeAttempt(attempts[0]);
  if (!f1.length) return { retry: false, fails: [] };
  if (attempts.length < 2) return { retry: true, fails: f1 };
  const f2 = judgeAttempt(attempts[1], { retry: true });
  return { retry: false, fails: f2.length ? [...f1.map((x) => `lần 1: ${x}`), ...f2.map((x) => `lần 2: ${x}`)] : [] };
}
