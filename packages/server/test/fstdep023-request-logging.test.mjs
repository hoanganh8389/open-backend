// [2026-12-29 09:11 PM Johnny Chu - Chu Hoàng Anh] OB-L1 FSTDEP023 — createServer tắt log yêu cầu của Fastify (lõi tự ghi một dòng 'xong yêu cầu') mà KHÔNG dùng
//   tuỳ chọn cũ `disableRequestLogging` ở gốc (Fastify 5.12 cảnh báo FSTDEP023, Fastify 6 bỏ). Hành vi giữ nguyên:
//   - observability bật (mặc định): không có dòng 'incoming request' / 'request completed' của Fastify, có dòng 'xong yêu cầu' của lõi;
//   - observability:false: log yêu cầu của Fastify vẫn như cũ (app tự lo);
//   - khởi động không phát cảnh báo FSTDEP023.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Writable } from 'node:stream';
import { csdlMoi, skip } from '../../platform/test/_csdl.mjs';

await csdlMoi('oc_t_fstdep023');
const warnings = [];
process.on('warning', (w) => warnings.push(w.code ?? w.name));
const S = await import('../dist/index.js');

const handles = [];
after(async () => { for (const h of handles) await h.close().catch(() => {}); });
const sink = () => {
  const lines = [];
  const stream = new Writable({ write(chunk, _enc, cb) { for (const l of String(chunk).split('\n')) if (l.trim()) lines.push(JSON.parse(l)); cb(); } });
  return { lines, stream };
};
const tick = () => new Promise((r) => setImmediate(r));

test('observability on (default): Fastify request lines suppressed, the core line written, no FSTDEP023 on start', { skip }, async () => {
  const { lines, stream } = sink();
  const s = await S.createServer({ profile: 'dev', tracing: false, logger: { level: 'info', stream } });
  handles.push(s);
  await s.start({ port: 0 });
  const r = await s.app.inject({ method: 'GET', url: '/api/v1/system/health' });
  assert.equal(r.statusCode, 200);
  await tick();
  const msgs = lines.map((l) => l.msg);
  assert.equal(msgs.includes('incoming request'), false, 'no Fastify "incoming request" line');
  assert.equal(msgs.includes('request completed'), false, 'no Fastify "request completed" line');
  assert.ok(lines.some((l) => l.msg === 'xong yêu cầu' && l.route === '/api/v1/system/health' && l.status === 200), "the core's own line is written");
  assert.equal(warnings.includes('FSTDEP023'), false, `no FSTDEP023 warning (got: ${warnings.join(', ') || 'none'})`);
});

test('observability:false: Fastify keeps its own request lines (the app handles request logging)', { skip }, async () => {
  const { lines, stream } = sink();
  const s = await S.createServer({ profile: 'dev', tracing: false, observability: false, logger: { level: 'info', stream } });
  handles.push(s);
  await s.app.inject({ method: 'GET', url: '/api/v1/system/health' });
  await tick();
  const msgs = lines.map((l) => l.msg);
  assert.ok(msgs.includes('incoming request') && msgs.includes('request completed'), `Fastify request lines present: ${msgs.join(' | ')}`);
  assert.equal(msgs.includes('xong yêu cầu'), false, 'no core line when observability is off');
  assert.equal(warnings.includes('FSTDEP023'), false, 'still no FSTDEP023');
});
