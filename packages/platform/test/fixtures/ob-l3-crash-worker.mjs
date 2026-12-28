// [2026-12-28 04:59 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — tiến trình con cho ob-l3-dispatcher-notify.test.mjs: giao việc cho 'obl3.sap',
//   handler làm tiến trình chết đột ngột (process.exit giữa giao dịch giao việc) — mô phỏng handler gây sập (hết bộ nhớ, lỗi native, bị giết).
//   Chỉ dùng trong test.
// [2026-12-28 05:41 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-259: maxAttempts 3 → 5 (ca thật: 5 lần sập ⇒ dead).
const { defineSubscriber, registerSubscribers, dispatchOnce } = await import('../../dist/core/events.js');

registerSubscribers([defineSubscriber({
  id: 'obl3.sap', module: 'obl3', on: ['obl3.sap.da-tao'], retry: { maxAttempts: 5, baseDelayMs: 0, maxDelayMs: 0 },
  async handle() { process.stdout.write('HANDLE\n'); process.exit(7); },
})]);
const r = await dispatchOnce({ tenantId: process.env.OBL3_TENANT, consumers: ['obl3.sap'] });
process.stdout.write(`IDLE ${JSON.stringify(r)}\n`);
process.exit(0);
