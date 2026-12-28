// [2026-12-28 10:19 PM Johnny Chu - Chu Hoàng Anh] OB-B1 — tiến trình con: createServer với nguồn migration app (OB_B1_APP_DIR), in `READY <json>` của readiness rồi đóng.
process.env.OTEL_SDK_DISABLED = 'true';
const S = await import('../../dist/index.js');
const server = await S.createServer({ profile: 'dev', migrations: [{ name: 'app', dir: process.env.OB_B1_APP_DIR }] });
try { process.stdout.write(`READY ${JSON.stringify(await server.readiness())}\n`); } finally { await server.close(); }
