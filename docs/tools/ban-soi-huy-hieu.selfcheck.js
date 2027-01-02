// [2026-12-31 08:48 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B6 — self-check trình duyệt của huy hiệu lỗi kỹ thuật (mockup ban-soi.html #i6 · #i6s · #i6m), CHỈ ĐỌC.
//
// Dùng ở đâu: trang của một app Open Backend có chân trang chung (`OpenSilkFooter`), vd app mẫu: VI_DU_DEV=1 INSPECTOR=dev node examples/server.mjs ⇒ http://127.0.0.1:8130/.
//   Không cần tham số URL. Chạy với BA vai để phủ các trạng thái i6s: (a) người có devtools:read, Bàn soi bật; (b) người không có devtools:read; (c) Bàn soi tắt (INSPECTOR rỗng).
//   Muốn thấy huy hiệu: làm một thao tác gây lỗi kỹ thuật (vd tắt máy chủ rồi bấm Lưu ⇒ 502) — self-check KHÔNG tự gây lỗi, không gửi gì, không ghi gì. Dán toàn bộ tệp vào Console.
// Kiểm gì: GET /api/v1/system/inspect/traces (cùng trang, credentials same-origin) để biết người xem có thanh Bàn soi hay không; rồi chỉ đọc DOM:
//   thanh `.bz-ins` · huy hiệu trên thanh `[data-mtc="huy-hieu"]` · huy hiệu riêng `[data-mtc="huy-hieu-rieng"]` · khay `.bz-mtc-tray` · mục Mã tra cứu `.bz-mtc` trong thẻ Lỗi.
// Không in: khoá, mã tra cứu đầy đủ, đường dẫn API, nội dung trace. Điều kiện chưa có ⇒ SKIP (không bao giờ đổi thành PASS). Chạy lại bao nhiêu lần cũng được.
(async () => {
  const SURFACE = location.origin + location.pathname;
  const rows = [];
  const add = (check, status, endpoint, detail) => rows.push({ check, status, endpoint, detail: String(detail ?? '').slice(0, 120) });
  const meta = document.querySelector('meta[name="vi-du-key"]');
  const headers = meta && meta.content && !meta.content.startsWith('__') ? { 'x-api-key': meta.content } : {};
  const T = '/api/v1/system/inspect/traces';
  let status = 0, body = null;
  try { const r = await fetch(`${T}?limit=1`, { credentials: 'same-origin', headers }); status = r.status; try { body = await r.json(); } catch { /* không phải JSON */ } } catch { status = 0; }
  const d = body && typeof body === 'object' && 'data' in body ? body.data : body;
  // Vai: có thanh = 200 + enabled !== false. Không quyền = 401 / 403. Bàn soi tắt = 404 (chưa gắn) hoặc enabled:false.
  const vai = status === 200 && d && d.enabled !== false ? 'co-thanh' : status === 401 || status === 403 ? 'khong-quyen' : status === 404 || (status === 200 && d && d.enabled === false) ? 'ban-soi-tat' : 'khong-ro';
  add('1. Vai người xem (i6s ③ ④ hay có thanh)', vai === 'khong-ro' ? 'SKIP' : 'PASS', T, { 'co-thanh': 'có devtools:read, Bàn soi bật ⇒ huy hiệu trên thanh', 'khong-quyen': `HTTP ${status} ⇒ huy hiệu đứng riêng + khay nhỏ (i6s ③)`, 'ban-soi-tat': 'Bàn soi tắt ⇒ huy hiệu đứng riêng + khay nhỏ (i6s ④)', 'khong-ro': `HTTP ${status} — không xác định được` }[vai]);

  const bar = document.querySelector('.bz-ins');
  const onBar = document.querySelector('.bz-ins [data-mtc="huy-hieu"]');
  const alone = document.querySelector('[data-mtc="huy-hieu-rieng"]');
  const badge = onBar || alone;
  const n = badge ? Number((badge.textContent.match(/(\d+)\s+lỗi kỹ thuật/) || [])[1] || NaN) : 0;

  if (vai === 'khong-ro') add('2. Huy hiệu ở đúng chỗ', 'SKIP', '[data-mtc]', 'bước 1 chưa xác định vai');
  else if (!badge) add('2. Huy hiệu ở đúng chỗ', 'SKIP', '[data-mtc]', 'chưa có lỗi kỹ thuật chưa xem (i6s ①) — gây một lỗi kỹ thuật rồi chạy lại');
  else if (vai === 'co-thanh') add('2. Huy hiệu ở đúng chỗ', onBar && !alone && bar ? 'PASS' : 'FAIL', '.bz-ins [data-mtc="huy-hieu"]', onBar && !alone ? 'trên thanh, không có huy hiệu riêng' : `trên thanh: ${Boolean(onBar)} · riêng: ${Boolean(alone)}`);
  else add('2. Huy hiệu ở đúng chỗ', alone && !onBar ? 'PASS' : 'FAIL', '[data-mtc="huy-hieu-rieng"]', alone && !onBar ? 'đứng riêng ở chân trang, không có thanh' : `trên thanh: ${Boolean(onBar)} · riêng: ${Boolean(alone)}`);

  if (!badge) add('3. Huy hiệu có chữ (không chỉ màu), N > 0', 'SKIP', '[data-mtc]', 'không có huy hiệu');
  else add('3. Huy hiệu có chữ (không chỉ màu), N > 0', Number.isInteger(n) && n > 0 && n <= 5 ? 'PASS' : 'FAIL', '[data-mtc]', `"⚠ ${n} lỗi kỹ thuật" · aria-label ${badge.getAttribute('aria-label') ? 'có' : 'thiếu'}`);

  const tray = document.querySelector('.bz-mtc-tray');
  if (vai === 'co-thanh') add('4. Khay nhỏ không đưa vào trace', 'SKIP', '.bz-mtc-tray', 'vai có thanh — khay nhỏ chỉ cho người không mở được Bàn soi');
  else if (!tray) add('4. Khay nhỏ không đưa vào trace', 'SKIP', '.bz-mtc-tray', 'khay chưa mở — bấm huy hiệu riêng rồi chạy lại');
  else {
    const leak = tray.querySelector('[data-act="mo-luot"], a[href*="soi="]');
    const nut = ['chep', 'bao-loi'].every((a) => tray.querySelector(`[data-act="${a}"]`));
    add('4. Khay nhỏ không đưa vào trace', !leak && nut ? 'PASS' : 'FAIL', '.bz-mtc-tray', !leak && nut ? 'chỉ mã + Chép + Báo lỗi; không Mở lượt, không liên kết Bàn soi' : `Mở lượt / liên kết soi: ${Boolean(leak)} · đủ Chép + Báo lỗi: ${nut}`);
  }

  const sec = document.querySelector('.bz-ins .bz-mtc');
  if (vai !== 'co-thanh') add('5. Mục Mã tra cứu trong thẻ Lỗi', 'SKIP', '.bz-ins .bz-mtc', 'chỉ có khi có thanh Bàn soi');
  else if (!sec) add('5. Mục Mã tra cứu trong thẻ Lỗi', 'SKIP', '.bz-ins .bz-mtc', 'bảng chưa mở ở thẻ Lỗi — bấm huy hiệu (hoặc mở Bàn soi ▸ Lỗi) rồi chạy lại');
  else {
    const dong = [...sec.querySelectorAll('tr[data-loai]')];
    const nhan = dong.every((tr) => /Lỗi kỹ thuật|Từ chối đúng luật/.test(tr.textContent));
    const mo = dong.map((tr) => tr.querySelector('[data-act="mo-luot"]'));
    const moLyDo = mo.every((b) => b && (!b.disabled || (b.title && b.title.length > 5)));
    const rong = /Chưa có lỗi nào ở tab này\./.test(sec.textContent);
    add('5. Mục Mã tra cứu trong thẻ Lỗi', (rong || (dong.length <= 5 && nhan && moLyDo)) ? 'PASS' : 'FAIL', '.bz-ins .bz-mtc', rong ? 'rỗng: "Chưa có lỗi nào ở tab này."' : `${dong.length} dòng · nhãn bằng chữ: ${nhan} · Mở lượt mờ có lý do: ${moLyDo}`);
  }

  const cam = sec ? sec.querySelectorAll('tr[data-loai="tu-choi"]').length : 0, kt = sec ? sec.querySelectorAll('tr[data-loai="ky-thuat"]').length : 0;
  if (!badge || !sec) add('6. Cam không đếm vào huy hiệu', 'SKIP', '[data-mtc] + .bz-mtc', 'cần cả huy hiệu và mục Mã tra cứu đang mở');
  else add('6. Cam không đếm vào huy hiệu', n <= kt ? 'PASS' : 'FAIL', '[data-mtc] + .bz-mtc', `huy hiệu ${n} · dòng kỹ thuật ${kt} · dòng cam ${cam}`);

  const clipOk = Boolean(window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText);
  add('7. Chép vào bộ nhớ tạm dùng được (i6s ⑥)', clipOk ? 'PASS' : 'SKIP', 'navigator.clipboard', clipOk ? 'ngữ cảnh an toàn, có clipboard' : 'không có clipboard (http trên mạng LAN) ⇒ bấm Chép phải hiện CLIPBOARD_BLOCKED + cách sửa (kiểm bằng mắt)');

  const cu = document.querySelector('.ma-tra-cuu, .mtc-tray, [data-ma-tra-cuu]');
  add('8. Không còn khay nổi cũ (i6s ⑤)', cu ? 'FAIL' : 'PASS', '.ma-tra-cuu / .mtc-tray', cu ? 'app còn vẽ khay nổi "Mã tra cứu" cũ cạnh huy hiệu' : 'không thấy khay nổi cũ');

  const w = document.documentElement.clientWidth;
  add('9. Tầng bố cục', 'PASS', 'viewport', w <= 640 ? `điện thoại (${w} px): khay là sheet đáy (i6m)` : `máy bàn (${w} px)`);

  console.log(`[ban-soi-huy-hieu.selfcheck] ${SURFACE} · ${new Date().toISOString()} · vai=${vai}`);
  console.table(rows);
  const k = (s) => rows.filter((r) => r.status === s).length;
  console.log(`[claude-handoff] phase=PHASE-006 task=S006-I6-MTC surface=${location.pathname} role=${vai} layout=${w <= 640 ? 'phone' : 'desktop'} pass=${k('PASS')} failed=${k('FAIL')} skipped=${k('SKIP')}`);
})();
