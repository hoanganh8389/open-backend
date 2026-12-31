// [2026-12-31 08:26 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B1 / B5 — kho mã tra cứu của web-shell (huy hiệu lỗi trên thanh Bàn soi, mockup i6 chủ duyệt 2026-12-31):
//   đếm chưa xem chỉ lỗi kỹ thuật (đỏ), từ chối đúng luật (cam) không đếm; giữ 5 lỗi gần nhất; mở ⇒ về 0; action-client ghi lỗi + mang traceId; chỉ mã, không câu máy chủ.
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const M = await import('../dist/ma-tra-cuu-model.js');
const { createHttpCall } = await import('../dist/action-client.js');

const T1 = '0af7651916cd43dd8448eb211c80319c';
const loi = (code, status, extra = {}) => M.docMaLoi({ status, method: 'POST', path: '/api/v1/actions/x', screen: '/don/12', error: { code, requestId: 'req-1', ...extra } });

beforeEach(() => M.khoMaTraCuu.xoa());

test('đếm chưa xem: lỗi kỹ thuật đếm, từ chối đúng luật không đếm; MODULE_DISABLED (403) và RATE_LIMITED (429) là kỹ thuật', () => {
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  M.khoMaTraCuu.ghi(loi('PERIOD_LOCKED', 409));
  M.khoMaTraCuu.ghi(loi('MODULE_DISABLED', 403));
  M.khoMaTraCuu.ghi(loi('RATE_LIMITED', 429));
  M.khoMaTraCuu.ghi(loi('VALIDATION_ERROR', 400));
  assert.equal(M.khoMaTraCuu.chuaXem(), 3);
  assert.equal(M.loaiLoi({ code: 'PERIOD_LOCKED', status: 409 }), 'tu-choi');
  assert.equal(M.loaiLoi({ code: 'LA_LAM', status: 418 }), 'tu-choi');
  assert.equal(M.loaiLoi({ code: 'LA_LAM', status: 502 }), 'ky-thuat');
});

test('giữ 5 lỗi gần nhất, mới nhất trước; đã xem ⇒ chưa xem về 0, danh sách giữ nguyên; lỗi mới sau đó lại đếm', () => {
  for (let i = 0; i < 7; i += 1) M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { requestId: `req-${i}` }));
  const ds = M.khoMaTraCuu.ds();
  assert.equal(ds.length, 5);
  assert.equal(ds[0].requestId, 'req-6');
  assert.equal(M.khoMaTraCuu.chuaXem(), 5);
  M.khoMaTraCuu.daXem();
  assert.equal(M.khoMaTraCuu.chuaXem(), 0);
  assert.equal(M.khoMaTraCuu.ds().length, 5);
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  assert.equal(M.khoMaTraCuu.chuaXem(), 1);
});

test('người nghe được báo khi ghi / xem / xoá; gỡ nghe thì thôi', () => {
  let n = 0;
  const go = M.khoMaTraCuu.nghe(() => { n += 1; });
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  M.khoMaTraCuu.daXem();
  go();
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  assert.equal(n, 2);
});

test('docMaLoi chỉ giữ mã: câu máy chủ bị bỏ, đường dẫn làm sạch, traceId sai khuôn bị bỏ', () => {
  const e = M.docMaLoi({ status: 409, method: 'post', path: '/api/v1/documents/HD-0012/post?x=1', screen: '/khach/Nguyễn', error: { code: 'PERIOD_LOCKED', message: 'Kỳ của Nguyễn Văn A đã khoá', requestId: 'req-9', traceId: T1.toUpperCase(), details: { reason: 'PERIOD_CLOSED', context: { step: 'period-check' } } }, now: new Date('2026-12-31T00:00:00Z') });
  assert.deepEqual(e, { code: 'PERIOD_LOCKED', status: 409, requestId: 'req-9', traceId: T1, reason: 'PERIOD_CLOSED', step: 'period-check', api: 'POST /api/v1/documents/:x/post', screen: '/khach/:x', at: '2026-12-31T00:00:00.000Z' });
  assert.ok(!JSON.stringify(e).includes('Nguyễn'));
  assert.equal(M.docMaLoi({ status: 0, method: 'GET', path: '/a', screen: '/', error: { traceId: 'xyz' } }).traceId, undefined);
  const chep = M.noiDungChep(e);
  assert.match(chep, /Mã lỗi: PERIOD_LOCKED \(PERIOD_CLOSED\) — HTTP 409/);
  assert.match(M.noiDungBaoLoi(e), /Kỳ kế toán đã khoá/); // câu mặc định của danh mục, không phải câu máy chủ
  assert.equal(M.tomTatMa(e), 'req-9 · 0af76519…');
});

test('action-client ghi lỗi vào kho và mang traceId trên CallError; gọi thành công không ghi', async () => {
  const body = (status, json) => ({ status, ok: status < 400, json: async () => json, headers: { get: () => null } });
  const replies = [body(500, { ok: false, error: { code: 'INTERNAL_ERROR', message: 'x', requestId: 'req-a', traceId: T1 } }), body(200, { ok: true, data: { a: 1 } })];
  const call = createHttpCall({ 'x.go': { method: 'POST', path: '/api/v1/x/:id' } }, { fetch: async () => replies.shift(), idempotencyKey: () => 'k' });
  await assert.rejects(call('x.go', { id: 'HD-1' }), (e) => e.code === 'INTERNAL_ERROR' && e.traceId === T1 && e.status === 500);
  assert.deepEqual(await call('x.go', { id: 'HD-2' }), { a: 1 });
  const ds = M.khoMaTraCuu.ds();
  assert.equal(ds.length, 1);
  assert.equal(ds[0].traceId, T1);
  assert.equal(ds[0].api, 'POST /api/v1/x/:x');
  assert.equal(M.khoMaTraCuu.chuaXem(), 1);
});

test('trả lời không phải JSON (502 của proxy) cũng được ghi là lỗi kỹ thuật, có requestId từ header nếu có', async () => {
  const call = createHttpCall({ 'x.get': { method: 'GET', path: '/api/v1/x' } }, { fetch: async () => ({ status: 502, ok: false, json: async () => { throw new Error('html'); }, headers: { get: (h) => (h === 'x-request-id' ? 'req-h' : null) } }) });
  await assert.rejects(call('x.get', {}), (e) => e.code === 'NETWORK_ERROR');
  const [e] = M.khoMaTraCuu.ds();
  assert.equal(e.code, 'INTERNAL_ERROR');
  assert.equal(e.requestId, 'req-h');
  assert.equal(M.loaiLoi(e), 'ky-thuat');
});
