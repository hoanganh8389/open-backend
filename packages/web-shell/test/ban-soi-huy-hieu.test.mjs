// [2026-12-31 08:47 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A1…A12 / B2 / B3 / B4 / B6 — huy hiệu lỗi kỹ thuật trên thanh Bàn soi + khay nhỏ khi không có thanh (mockup i6 / i6s / i6m, chủ duyệt 2026-12-31).
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

const M = await import('../dist/ma-tra-cuu-model.js');
const B = await import('../dist/error-badge.js');
const { InspectorBar } = await import('../dist/inspector-bar.js');

const T1 = '0af7651916cd43dd8448eb211c80319c', T2 = '1bf7651916cd43dd8448eb211c80319d';
const loi = (code, status, extra = {}) => M.docMaLoi({ status, method: 'POST', path: '/api/v1/actions/x', screen: '/don', error: { code, requestId: 'req-1', ...extra } });
const call = async () => ({ data: { enabled: true, traces: [] } });
const summary = { traceId: T1, root: 'HTTP POST /api/v1/actions/x', durationMs: 12, sqlCount: 1, sqlMs: 1, errors: 1 };
const detail = { ...summary, spans: [], groups: [], actions: [{ spanId: '2', action: 'x', outcome: 'error', code: 'INTERNAL_ERROR', durationMs: 10 }] };
const bar = (over = {}) => renderToStaticMarkup(h(InspectorBar, { call, initial: { traces: [summary], detail, enabled: true, ...over } }));

beforeEach(() => M.khoMaTraCuu.xoa());

test('A1 / A8: huy hiệu "⚠ N lỗi kỹ thuật" trên thanh khi có lỗi kỹ thuật chưa xem (có chữ, không chỉ màu); cam không đếm; không lỗi ⇒ không huy hiệu', () => {
  assert.ok(!bar().includes('data-mtc="huy-hieu"'), 'chưa có lỗi');
  M.khoMaTraCuu.ghi(loi('PERIOD_LOCKED', 409));
  assert.ok(!bar().includes('data-mtc="huy-hieu"'), 'chỉ lỗi cam');
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  M.khoMaTraCuu.ghi(loi('GATEWAY_UNAVAILABLE', 503));
  const html = bar();
  assert.match(html, /data-mtc="huy-hieu"[^>]*>⚠ 2 lỗi kỹ thuật</);
});

test('A2 / B2: bấm huy hiệu ⇒ mở Bàn soi ở lượt lỗi kỹ thuật mới nhất, thẻ Lỗi; N về 0; lỗi không có traceId ⇒ mở thẻ Lỗi, không chọn lượt', () => {
  const mo = [];
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  M.khoMaTraCuu.ghi(loi('PERIOD_LOCKED', 409, { traceId: T2 }));
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  B.moLoiMoiNhat({ openInspector: (id, tab) => mo.push([id, tab]), openErrorsTab: () => mo.push(['(thẻ Lỗi)']) });
  assert.deepEqual(mo, [[T1, 'errors']]);
  assert.equal(M.khoMaTraCuu.chuaXem(), 0);
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  B.moLoiMoiNhat({ openInspector: (id, tab) => mo.push([id, tab]), openErrorsTab: () => mo.push(['(thẻ Lỗi)']) });
  assert.deepEqual(mo.at(-1), ['(thẻ Lỗi)']);
});

test('A3 / A7 / B3: thẻ Lỗi có mục Mã tra cứu (5 gần nhất, nhãn loại bằng chữ); Mở lượt mờ + lý do khi không có traceId hoặc lượt đã rơi khỏi bộ đệm', () => {
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500));
  M.khoMaTraCuu.ghi(loi('PERIOD_LOCKED', 409, { traceId: T2 }));
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  const html = bar({ open: true, tab: 'errors' });
  assert.match(html, /Mã tra cứu · 3 gần nhất/);
  assert.match(html, /Lỗi kỹ thuật/);
  assert.match(html, /Từ chối đúng luật/);
  const moLuot = [...html.matchAll(/<button[^>]*data-act="mo-luot"[^>]*>/g)].map((m) => m[0]);
  assert.equal(moLuot.length, 3);
  assert.ok(!moLuot[0].includes('disabled'), 'T1 có trong bộ đệm ⇒ mở được');
  assert.match(moLuot[1], /disabled[^>]*title="Lượt đã rơi khỏi bộ đệm của Bàn soi"|title="Lượt đã rơi khỏi bộ đệm của Bàn soi"[^>]*disabled/);
  assert.match(moLuot[2], /title="Lỗi này không có traceId \(truy vết tắt khi lỗi xảy ra\)"/);
  assert.equal((html.match(/data-act="chep"/g) ?? []).length, 3);
  assert.equal((html.match(/data-act="bao-loi"/g) ?? []).length, 3);
});

test('A8: chưa có lỗi ⇒ mục ghi "Chưa có lỗi nào ở tab này."', () => {
  assert.match(bar({ open: true, tab: 'errors' }), /Chưa có lỗi nào ở tab này\./);
});

test('A9 / A10 / B4: khay nhỏ (không có thanh) — chỉ mã + Chép + Báo lỗi + ◀ ▶ 1/N; không Mở lượt, không đường dẫn Bàn soi; không lỗi kỹ thuật chưa xem ⇒ không vẽ gì', () => {
  assert.equal(renderToStaticMarkup(h(B.KhayMaTraCuu, {})), '');
  M.khoMaTraCuu.ghi(loi('PERIOD_LOCKED', 409));
  assert.equal(renderToStaticMarkup(h(B.KhayMaTraCuu, {})), '', 'lỗi cam không bật huy hiệu');
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  const chip = renderToStaticMarkup(h(B.KhayMaTraCuu, {}));
  assert.match(chip, /data-mtc="huy-hieu-rieng"[^>]*>⚠ 1 lỗi kỹ thuật</);
  const khay = renderToStaticMarkup(h(B.KhayMaTraCuu, { initialOpen: true }));
  assert.match(khay, /data-act="chep"/);
  assert.match(khay, /data-act="bao-loi"/);
  assert.match(khay, /1\/2/);
  assert.match(khay, /req-1/);
  assert.ok(!/mo-luot|soi=|Mở Bàn soi/.test(khay), 'không đường vào trace');
  assert.match(khay, /Không có quyền mở Bàn soi — gửi mã cho người quản trị\./);
});

test('A11: không chép được (http LAN, trình duyệt chặn) ⇒ lỗi CLIPBOARD_BLOCKED đủ bốn trường; chép được ⇒ ok', async () => {
  const blocked = await B.chepMa('x', undefined);
  assert.equal(blocked.ok, false);
  assert.deepEqual(Object.keys(blocked.error).sort(), ['code', 'help', 'hint', 'message']);
  assert.equal(blocked.error.code, 'CLIPBOARD_BLOCKED');
  assert.match(blocked.error.hint, /^[A-ZĐ]/);
  const rejected = await B.chepMa('x', { writeText: async () => { throw new Error('denied'); } });
  assert.equal(rejected.error.code, 'CLIPBOARD_BLOCKED');
  let got;
  const ok = await B.chepMa('mã', { writeText: async (s) => { got = s; } });
  assert.deepEqual(ok, { ok: true });
  assert.equal(got, 'mã');
});

test('B5: nội dung Chép / Báo lỗi của huy hiệu là hàm của mô hình (chỉ mã)', () => {
  const e = loi('INTERNAL_ERROR', 500, { message: 'Khách Nguyễn Văn A', traceId: T1 });
  assert.equal(B.noiDungNut(e, 'chep'), M.noiDungChep(e));
  assert.equal(B.noiDungNut(e, 'bao-loi'), M.noiDungBaoLoi(e));
  assert.ok(!B.noiDungNut(e, 'bao-loi').includes('Nguyễn'));
});

// [2026-12-31 09:15 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 / A10 — nút thêm của app (vd Bàn điều tra) trên mỗi dòng: chỉ người có devtools:read; lõi không biết đường dẫn của app
// [2026-12-31 09:53 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 — đăng ký bằng datHanhDongMaTraCuu (InspectorBar / OpenSilkFooter giữ chữ ký cũ: api-surface)
test('A6: datHanhDongMaTraCuu của app ⇒ nút thêm trên mỗi dòng Mã tra cứu của thanh (người có devtools:read); when ẩn nút cho lỗi không hợp; bỏ đăng ký ⇒ mất', () => {
  M.khoMaTraCuu.ghi(loi('PERIOD_LOCKED', 409));
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  B.datHanhDongMaTraCuu([{ label: 'Bàn điều tra', onClick: () => {}, when: (e) => e.code === 'INTERNAL_ERROR' }]);
  try {
    const html = renderToStaticMarkup(h(InspectorBar, { call, initial: { traces: [summary], detail, enabled: true, open: true, tab: 'errors' } }));
    assert.equal((html.match(/data-act="them"[^>]*>Bàn điều tra</g) ?? []).length, 1);
  } finally { B.datHanhDongMaTraCuu(undefined); }
  assert.ok(!bar({ open: true, tab: 'errors' }).includes('data-act="them"'), 'bỏ đăng ký ⇒ không có nút');
});

test('A6: InspectorBar / OpenSilkFooter không nhận prop errorActions (giữ chữ ký 0.9.18)', () => {
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  const html = renderToStaticMarkup(h(InspectorBar, { call, initial: { traces: [summary], detail, enabled: true, open: true, tab: 'errors' }, errorActions: [{ label: 'X', onClick: () => {} }] }));
  assert.ok(!html.includes('data-act="them"'), 'prop cũ không có tác dụng — đăng ký bằng datHanhDongMaTraCuu');
});

test('A10: khay riêng — nút thêm chỉ khi người xem có devtools:read (Bàn soi tắt ở bản chạy thật); không quyền ⇒ không có', () => {
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  const actions = [{ label: 'Bàn điều tra', onClick: () => {} }];
  B.datHanhDongMaTraCuu(actions);
  let reg; try { reg = renderToStaticMarkup(h(B.KhayMaTraCuu, { initialOpen: true, canInspect: true })); } finally { B.datHanhDongMaTraCuu(undefined); }
  assert.match(reg, /data-act="them"[^>]*>Bàn điều tra</, 'khay riêng đọc hành động đã đăng ký');
  const co = renderToStaticMarkup(h(B.KhayMaTraCuu, { initialOpen: true, actions, canInspect: true }));
  assert.match(co, /data-act="them"[^>]*>Bàn điều tra</);
  assert.ok(!/mo-luot|soi=/.test(co), 'vẫn không đường vào trace');
  const khong = renderToStaticMarkup(h(B.KhayMaTraCuu, { initialOpen: true, actions, canInspect: false }));
  assert.ok(!khong.includes('data-act="them"'));
  assert.match(khong, /Không có quyền mở Bàn soi/);
});

test('B1: không tới được máy chủ (fetch ném lỗi) ⇒ ghi lỗi kỹ thuật status 0, lỗi gốc vẫn ném ra', async () => {
  const { createHttpCall } = await import('../dist/action-client.js');
  const call2 = createHttpCall({ 'x.get': { method: 'GET', path: '/api/v1/x' } }, { fetch: async () => { throw new TypeError('Failed to fetch'); } });
  await assert.rejects(call2('x.get', {}), (e) => e instanceof TypeError);
  const [e] = M.khoMaTraCuu.ds();
  assert.equal(e.status, 0);
  assert.equal(e.code, 'INTERNAL_ERROR');
  assert.equal(M.khoMaTraCuu.chuaXem(), 1);
});

// [2026-12-31 10:11 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 — đăng ký idempotent + gỡ đúng phạm vi (yêu cầu của OB-L0)
test('A6: datHanhDongMaTraCuu — đăng ký lại cùng nhãn không nhân đôi nút; hàm trả về gỡ đúng hành động của lần gọi đó', () => {
  M.khoMaTraCuu.ghi(loi('INTERNAL_ERROR', 500, { traceId: T1 }));
  const nut = () => renderToStaticMarkup(h(B.KhayMaTraCuu, { initialOpen: true, canInspect: true })).match(/data-act="them"[^>]*>[^<]+</g) ?? [];
  try {
    const goA1 = B.datHanhDongMaTraCuu([{ label: 'Bàn điều tra', onClick: () => {} }]);
    const goA2 = B.datHanhDongMaTraCuu([{ label: 'Bàn điều tra', onClick: () => {} }]);
    assert.equal(nut().length, 1, 'cùng nhãn ⇒ một nút');
    const goB = B.datHanhDongMaTraCuu([{ label: 'Mở phiếu', onClick: () => {} }]);
    assert.equal(nut().length, 2);
    goA1(); // đã bị lần gọi sau thay ⇒ không gỡ
    assert.equal(nut().length, 2, 'hàm gỡ cũ không gỡ bản đăng ký mới');
    goA2(); goA2();
    assert.deepEqual(nut().map((x) => x.replace(/.*>/, '').replace('<', '')), ['Mở phiếu']);
    goB();
    assert.equal(nut().length, 0);
  } finally { B.datHanhDongMaTraCuu(undefined); }
});
