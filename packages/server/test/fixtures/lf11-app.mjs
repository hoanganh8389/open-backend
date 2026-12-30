// [2026-12-31 01:42 AM Johnny Chu - Chu Hoàng Anh] OB-L4 LF-11 slice 2 — child process: a real @bizcity/server (dev, auth), listens on a random
//   127.0.0.1 port and prints `LF11-PORT <n>`; runs until the parent kills it. DATABASE_URL comes from the parent (its own throwaway database).
process.env.OTEL_SDK_DISABLED = 'true';
const S = await import('../../dist/index.js');
const s = await S.createServer({ profile: 'dev', auth: true });
const addr = await s.start({ port: 0, host: '127.0.0.1' });
const port = typeof addr === 'object' && addr?.port ? addr.port : s.app.server.address().port;
process.stdout.write(`LF11-PORT ${port}\n`);
