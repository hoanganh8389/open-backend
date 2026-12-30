// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-30 10:41 PM Johnny Chu - Chu Hoàng Anh] L-305 — một helper dùng chung cho test sinh app thật qua biến PORT (cli, server, examples):
//   chọn cổng trống rồi trả lại ⇒ tiến trình khác có thể giành trước khi app bind (EADDRINUSE, cả tệp đỏ trên máy tải nặng — L-303).
//   App mẫu chỉ in `READY <state>` (không in cổng) nên chưa dùng được "cổng 0 + báo lại" mà không đổi template (việc sau, ghi ở PR).
//   Ở đây: app thoát vì EADDRINUSE trước READY ⇒ chọn cổng khác, thử lại (tối đa 5 lần), mỗi lần thử lại in một dòng ra stderr — không im lặng.
//   PORT_RETRY_CHIEM=1: chiếm cổng vừa chọn ở lần thử đầu (giả lập tiến trình khác giành) — bằng chứng tất định.
import { createServer } from 'node:net';

/** Một cổng trống ngay lúc này (có thể bị giành lại trước khi dùng — vì thế mới có startOnFreePort). */
export const freePort = () => new Promise((ok, no) => { const s = createServer(); s.once('error', no); s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => ok(port)); }); });

const chiem = [];
/** Giữ cổng `port` cho tới hết tiến trình test (giả lập va chạm). */
async function giu(port) { const s = createServer(); await new Promise((ok, no) => { s.once('error', no); s.listen(port, '127.0.0.1', ok); }); s.unref(); chiem.push(s); }

/**
 * Khởi động một tiến trình trên một cổng trống, thử lại khi cổng bị giành (EADDRINUSE trước khi sẵn sàng).
 * spawnAt(port) ⇒ ChildProcess (stdout / stderr là pipe). Trả { child, port, out(), done } — done là Promise mã thoát.
 * Không sẵn sàng vì lý do khác (thoát với lỗi khác, hết giờ) ⇒ trả về như cũ để test tự khẳng định (không nuốt lỗi).
 */
export async function startOnFreePort(spawnAt, { ready = /READY/, tries = 5, label = 'app', timeoutMs = 60_000, port: first } = {}) {
  for (let k = 1; ; k += 1) {
    const port = k === 1 && first ? first : await freePort();
    if (k === 1 && process.env.PORT_RETRY_CHIEM) await giu(port);
    const child = spawnAt(port);
    let out = '';
    child.stdout?.on('data', (b) => { out += b; }); child.stderr?.on('data', (b) => { out += b; });
    const done = new Promise((ok) => child.once('exit', (code) => ok(code)));
    const t0 = Date.now();
    while (!ready.test(out) && child.exitCode === null && child.signalCode === null && Date.now() - t0 < timeoutMs) await new Promise((ok) => setTimeout(ok, 50));
    if (!ready.test(out) && (child.exitCode !== null || child.signalCode !== null) && /EADDRINUSE/.test(out) && k < tries) {
      process.stderr.write(`[port-retry] ${label}: port ${port} taken (EADDRINUSE), retry ${k}/${tries - 1} on a new port\n`);
      continue;
    }
    return { child, port, out: () => out, done };
  }
}

// [2026-12-30 11:16 PM Johnny Chu - Chu Hoàng Anh] L-305 lát server — cùng luật cho việc không phải một tiến trình con (vd `docker compose up` công bố cổng):
//   attempt(port) ⇒ { taken, value }; taken = cổng bị giành ⇒ cổng mới, thử lại (tối đa `tries`), mỗi lần một dòng [port-retry]. Trả { port, value } của lần cuối.
export async function withPortRetry(attempt, { tries = 5, label = 'app', port: first } = {}) {
  for (let k = 1; ; k += 1) {
    const port = k === 1 && first ? first : await freePort();
    if (k === 1 && process.env.PORT_RETRY_CHIEM) await giu(port);
    const { taken, value } = await attempt(port);
    if (taken && k < tries) { process.stderr.write(`[port-retry] ${label}: port ${port} taken, retry ${k}/${tries - 1} on a new port\n`); continue; }
    return { port, value };
  }
}

// [2026-12-31 01:50 AM Johnny Chu - Chu Hoàng Anh] L-305 cổng 0 — mẫu nay in `READY <state> http://127.0.0.1:<port>` (#1292): app tự bind PORT=0 và báo cổng thật ⇒
//   không còn khoảng hở "chọn cổng rồi trả lại", không cần thử lại. Dùng cho app mẫu chạy lõi hiện tại (lõi cũ hơn #1292 không in địa chỉ ⇒ dùng startOnFreePort).
//   spawnAt(0) ⇒ ChildProcess. Dòng READY / NOT READY có mà KHÔNG có địa chỉ ⇒ dừng app và ném lỗi (không đoán cổng). App thoát trước dòng READY ⇒ port null, test tự khẳng định.
const ADDR = /^(?:NOT )?READY .*?http:\/\/[^\s:]+:(\d+)/m;
export async function startOnPortZero(spawnAt, { ready = /^(?:NOT )?READY /m, label = 'app', timeoutMs = 60_000 } = {}) {
  const child = spawnAt(0);
  let out = '';
  child.stdout?.on('data', (b) => { out += b; }); child.stderr?.on('data', (b) => { out += b; });
  const done = new Promise((ok) => child.once('exit', (code) => ok(code)));
  const t0 = Date.now();
  while (!ready.test(out) && child.exitCode === null && child.signalCode === null && Date.now() - t0 < timeoutMs) await new Promise((ok) => setTimeout(ok, 50));
  const seen = ready.test(out);
  const port = seen ? Number(ADDR.exec(out)?.[1] ?? 0) || null : null;
  if (seen && !port) { child.kill(); await done; throw new Error(`${label}: the READY line has no address (core older than the READY-port line?) — use startOnFreePort:\n${out.slice(-600)}`); }
  return { child, port, out: () => out, done };
}
