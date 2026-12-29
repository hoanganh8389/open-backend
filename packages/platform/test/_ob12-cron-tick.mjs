// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2 cron: tiến trình con của ob12-cron.test.mjs — một "máy chủ API" thứ hai gọi tickClock
//   cùng một thời điểm với tiến trình kia (DATABASE_URL, DB_SET_ROLE do tiến trình cha truyền). In số sự kiện tiến trình này phát được.
//   node _ob12-cron-tick.mjs <iso now> <startAtMs> <tenantId,…>
process.env.NODE_ENV = 'test';
process.env.OTEL_SDK_DISABLED = 'true';
const [now, startAt, tenants] = process.argv.slice(2);
const J = await import('../dist/core/jobs.js');
const EV = await import('../dist/core/events.js');
const { db } = await import('../dist/db/client.js');
J.registerJobs([J.defineSchedule({ id: 'thucron.hai-tien-trinh', module: 'thucron', every: { cron: '*/5 * * * *' }, handle: async () => {} })]);
await new Promise((ok) => setTimeout(ok, Math.max(0, Number(startAt) - Date.now())));
const n = await EV.tickClock(new Date(now), { tenantIds: tenants.split(',') });
console.log(JSON.stringify({ n }));
await db.destroy();
