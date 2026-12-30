// [2026-12-30 12:14 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-292: tiến trình con của l292-csdl-rieng-tien-trinh.test.mjs (không phải tệp test).
//   node _l292-con.mjs <tên logic> <giữ ms>: dựng CSDL thử bằng csdlMoi, giữ một kết nối `giữ ms`, rồi in một dòng JSON { name, ok } và thoát bình thường
//   (beforeExit của _csdl.mjs xoá CSDL). Lỗi ⇒ in { ok: false, code, message } và thoát 1.
import pg from 'pg';
import { csdlMoi } from './_csdl.mjs';

const [logical, giu] = process.argv.slice(2);
try {
  const url = await csdlMoi(logical);
  const c = new pg.Client({ connectionString: url });
  await c.connect();
  await new Promise((ok) => setTimeout(ok, Number(giu)));
  await c.query('SELECT 1');
  await c.end();
  console.log(JSON.stringify({ ok: true, name: new URL(url).pathname.slice(1), pid: process.pid }));
} catch (e) {
  console.log(JSON.stringify({ ok: false, code: e?.code ?? null, message: String(e?.message ?? e).slice(0, 200) }));
  process.exitCode = 1;
}
