// [2026-12-06 07:00 PM Johnny Chu - Chu Hoàng Anh] UIF-OS-4g — UIF-AT14 "gọn CSDL và hiệu năng" của LÕI, chạy THẬT trên PostgreSQL, số đo thật theo tải CÔNG BỐ (không số giả):
//   tải công bố = 1 tenant, 30 chuỗi TSCĐ × 7 bước = 210 lần gọi (đổi bằng UIF_AT14_CHAINS; ~1 phút trên máy thử) cổng ghi `recordItemSteps`, mỗi lần một bước (đường nóng của app).
//   (1) N+1: số truy vấn CSDL của một lệnh gọi KHÔNG tỉ lệ thuận số bước trong lô.  (2) trễ + việc: trung vị trễ tuyệt đối có trần rộng (bỏ chuỗi khởi động); số dòng CSDL đọc mỗi lần gọi KHÔNG tăng khi bảng lớn lên (50 lần đầu vs 50 lần cuối). Tăng trễ theo giờ đồng hồ chỉ ghi.
//   (3) chỉ mục: bốn truy vấn truy vết / đọc lại CÓ chỉ mục dùng được (EXPLAIN với enable_seqscan=off không còn Seq Scan; bảng nhỏ thì planner tự chọn quét tuần tự là đúng, nên phải ép).  (4) meta: ghi 210 bước không tạo thêm bảng nào (R-STD-UIF-4).
//   Ngoài phạm vi (nói thật): máy thử dùng chung, không phải máy chủ sản xuất ⇒ số tuyệt đối chỉ là MỐC, không phải cam kết SLA; đọc hành trình `core.item.journey` do app giữ dòng ⇒ đo ở app.
//   Đặt UIF_AT14_OUT=<tệp> để ghi số đo dạng JSON (kiem-uif đọc lại và in vào bảng phủ).
//
// [2026-12-29 11:20 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16: ĐỔI CÁI CHẶN của (2) (điều phối OB-L0 duyệt 2026-12-29).
//   Trước: chặn khi p95 giờ đồng hồ toàn bộ ≥ 2000 ms, hoặc p95 100 lần cuối ≥ 3× p95 100 lần đầu.
//   Vì sao đổi: cổng trước merge chạy tới 4 bộ test song song trên cùng Postgres. Trên cùng mã, p95 100 lần đầu đo được 300–1834 ms, p95 toàn bộ tới 1735 ms ⇒ lật đỏ khi mã đúng.
//   Và nó BỎ LỌT hồi quy thật: cấy quét cả bảng ⇒ trễ chỉ tăng 1,33×. Đã thử trung vị + bỏ khởi động, và chia cho mốc SELECT 1 đo xen kẽ: ổn định khi mã đúng nhưng vẫn
//   lọt ca cấy (mốc SELECT 1 tự nhảy 1,7 → 7,6 ms vì tải lane khác).
//   Nay CHẶN: (a) trung vị tuyệt đối < 1000 ms sau chuỗi khởi động; (b) số dòng CSDL đọc mỗi lần gọi (seq_tup_read + idx_tup_fetch), 50 lần đầu so 50 lần cuối, < 2×;
//   (c) N+1, chỉ mục (EXPLAIN), 0 bảng mới — giữ nguyên. CHỈ GHI: tăng trễ theo giờ đồng hồ (grow_raw) và p95.
//   Số đo (210 lần gọi; số dòng = mỗi lần gọi, đầu → cuối):
//     ca                         | số dòng đọc       | tăng số dòng | tăng trễ (trung vị) | trung vị tuyệt đối | kết quả
//     không cấy                  | 8,68 → 8,72 (3/3 lần giống hệt) | 1,00×     | 0,98×               | 31 ms              | đạt
//     cấy scan (quét cả bảng)    | 33–48 → 160–246   | 4,18–6,54×     | 1,33×               | 34 ms              | ĐỎ (số dòng) — luật cũ cho qua
//     cấy const (+1,1 s mỗi lần) | —                 | —            | 0,89–0,95×          | 1140–1305 ms       | ĐỎ (trung vị tuyệt đối)
//     cấy grow (2 ms × lần gọi)  | 10,3 → 8,7        | 0,85×        | 1,53–5,04×          | 253–432 ms         | ĐẠT — ĐIỂM MÙ ĐÃ BIẾT: chậm thuần giờ đồng hồ, không thêm việc CSDL
//   Chạy lại một ca: UIF_AT14_PLANT=scan|const|grow UIF_AT14_OUT=<tệp> node --test packages/platform/test/item-perf.test.mjs (cổng không đặt biến này).
import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import pg from 'pg';
import { z } from 'zod';
import { csdlMoi, themDonVi, nguoi, skip } from './_csdl.mjs';
import { judgeAttempt, verdict, rowsSlope } from './_at14-verdict.mjs';

const url = await csdlMoi('oc_t_item_perf');
const { runAction, defineAction } = await import('../dist/core/actions.js');
const { db, pool } = await import('../dist/db/client.js');
const T = await import('../dist/core/item-types.js');
const R = await import('../dist/core/item-record.js');
const { clearPorts } = await import('../dist/core/ports.js');
const { newId } = await import('@bizcity/contracts');

const stepAction = defineAction({
  id: 'uifdemo.item.step', title: 'Ghi bước vòng đời (đo)', permission: 'documents:write', effect: 'write', idempotency: 'required', sideEffects: ['documents'],
  input: z.object({ steps: z.array(z.any()) }), output: z.object({ results: z.array(z.any()) }), expose: {},
  async handler(ctx, { steps }) { await plant(); return { results: await R.recordItemSteps(ctx, steps) }; },
});

// đếm truy vấn thật gửi tới PostgreSQL (mọi kết nối của tiến trình này)
let queries = 0; const realQuery = pg.Client.prototype.query;
pg.Client.prototype.query = function (...a) { queries += 1; return realQuery.apply(this, a); };

let t1, c;
before(async () => { if (!url) return; t1 = await themDonVi(url, 'perf-1'); c = new pg.Client({ connectionString: url }); await c.connect(); });
after(async () => { pg.Client.prototype.query = realQuery; await c?.end(); await db.destroy(); });
beforeEach(() => { T.clearItemTypes(); clearPorts(); });
let k = 0;
// [2026-12-29 11:20 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16: ba ca cấy (fixture) chứng minh phép kiểm còn đỏ được; chỉ bật khi đặt UIF_AT14_PLANT, cổng không đặt.
//   scan  = mỗi lần gọi quét cả bảng document_versions (hồi quy thật kiểu thiếu chỉ mục) ⇒ đỏ ở "số dòng đọc".
//   const = mỗi lần gọi chờ thêm 1,1 s ⇒ đỏ ở "trung vị tuyệt đối".
//   grow  = chờ 2 ms × số lần đã gọi (chậm thuần giờ đồng hồ, không thêm việc CSDL) ⇒ ĐIỂM MÙ ĐÃ BIẾT: không chặn, chỉ hiện ở grow_raw trong số đo.
let plantN = 0;
const plant = async () => {
  const p = process.env.UIF_AT14_PLANT;
  if (p === 'scan') await db.selectFrom('document_versions').select((e) => e.fn.countAll().as('n')).execute();
  if (p === 'const') await new Promise((res) => setTimeout(res, 1100));
  if (p === 'grow') await new Promise((res) => setTimeout(res, 2 * plantN++));
};
const chu = () => nguoi(t1, 1, 'documents:read', 'documents:write');
const goi = (steps) => runAction(stepAction, { steps }, { auth: chu(), requestId: `r-pf-${++k}`, idempotencyKey: `pf-khoa-${String(k).padStart(6, '0')}` });
const prof = (id) => T.listItemProfiles().find((p) => p.id === id);
const reg = (id) => { const p = prof(id); return T.defineItemType({ key: `std.${id}`, extends: id, capabilities: [...p.required], transitions: p.transitions.filter((x) => !x.optional).map((x) => x.id), keys: [...p.keys] }); };
const step = (type, t, doc, prev, item) => ({ typeKey: `std.${type}`, typeVersion: 1, transition: t.id, fromState: t.from, doc, ...(prev ? { prev } : {}), keys: { item_id: item, qty: '1', uom: 'cai', purpose: 'noi-bo' } });
// [2026-12-29 11:20 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16: số dòng CSDL đã đọc (seq_tup_read + idx_tup_fetch) của mọi bảng public — đo VIỆC, không đo giờ.
//   CSDL riêng của test ⇒ chỉ test này đọc.
// [2026-12-29 11:49 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16 (L-279): PG ≥ 15 đẩy thống kê của một tiến trình chậm tới ~10 s khi bị giới hạn tần suất ⇒ "đứng yên 1,5 s" không đủ: trong cổng
//   (chạy nhanh) cửa sổ đầu đếm thiếu (tenants 1,4 dòng/lần so với 6,8) ⇒ ×5,4 giả. Nay mượn hết kết nối của pool, gọi pg_stat_force_next_flush() trên từng cái ⇒ mỗi tiến trình
//   đẩy ngay khi rảnh; rồi mới đọc tới khi đứng yên.
const flushPool = async () => { const n = pool.totalCount; const cs = await Promise.all(Array.from({ length: n }, () => pool.connect()));
  try { await Promise.all(cs.map((x) => x.query('SELECT pg_stat_force_next_flush()'))); } finally { cs.forEach((x) => x.release()); } };
const tup = async () => { await flushPool(); let prev = -1, t0 = Date.now();
  for (;;) { await new Promise((r) => setTimeout(r, 400)); await c.query('SELECT pg_stat_clear_snapshot()');
    const n = Number((await c.query("SELECT coalesce(sum(coalesce(seq_tup_read,0) + coalesce(idx_tup_fetch,0)),0)::bigint n FROM pg_stat_user_tables WHERE schemaname = 'public'")).rows[0].n);
    if (n === prev && Date.now() - t0 > 1500) return n; if (Date.now() - t0 > 15000) return n; prev = n; } };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))]; };
const tables = async () => (await c.query("SELECT count(*)::int n FROM information_schema.tables WHERE table_schema = 'public'")).rows[0].n;
const plan = async (sql, params) => { await c.query('SET enable_seqscan = off'); try { return JSON.stringify((await c.query(`EXPLAIN (FORMAT JSON) ${sql}`, params)).rows[0]['QUERY PLAN']); } finally { await c.query('RESET enable_seqscan'); } };

const CHAINS = Number(process.env.UIF_AT14_CHAINS ?? 30); const out = { load: { tenants: 1, chains: CHAINS, steps_per_chain: 7, calls: CHAINS * 7 } };

test('AT14: tải công bố (30 chuỗi × 7 bước) — không N+1, trễ không xấu đi khi bảng lớn lên, chỉ mục được dùng, 0 bảng mới', { skip, timeout: 600000 }, async () => {
  reg('fixed_asset'); const path = prof('fixed_asset').golden_path; assert.equal(path.length, 7);
  const tr = (n) => prof('fixed_asset').transitions.find((x) => x.id === n);

  // (1) N+1 — cùng chuỗi, lô 1 bước so với lô 7 bước (khác chứng từ): số truy vấn không nhân theo số bước
  const a = newId('item'); const b = newId('item');
  queries = 0; await goi([step('fixed_asset', tr(path[0]), 'uifdemo.step:pfn1A', undefined, a)]); const q1 = queries;
  queries = 0; await goi(Array.from({ length: 7 }, (_, i) => step('fixed_asset', tr(path[0]), `uifdemo.step:pfn7B${i}`, undefined, b))); const q7 = queries;
  out.queries = { batch1: q1, batch7: q7 }; if (process.env.UIF_AT14_OUT) writeFileSync(process.env.UIF_AT14_OUT, JSON.stringify(out, null, 2));
  assert.ok(q7 < q1 * 7, `N+1: lô 7 bước = ${q7} truy vấn, lô 1 bước = ${q1} (phải < ${q1 * 7})`);

  // (2) tải công bố
  // [2026-12-31 02:34 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — UIF-C16.retry (L-314): cổng đầy đủ của OB-L4 đỏ ở đây khi mã đúng (chạy riêng 2/2 qua). Hai cái CHẶN của (2) đo dưới tải của máy dùng chung.
  //   Nay: đo một lần; nếu một cái CHẶN đỏ thì GHI số đo lần đầu (out.attempts[0]) rồi đo lại MỘT lần trên chuỗi mới; chỉ chặn khi CẢ HAI lần đỏ.
  //   Không giấu hồi quy thật: ca cấy scan / const đỏ ở cả hai lần (hồi quy là tất định, tải thì không). Lần đầu đỏ luôn hiện trong số đo và trong dòng của kiem-uif.
  const tablesBefore = await tables(); const TOTAL = CHAINS * 7; const WARM = path.length; const WIN = 50;
  const measure = async (tag) => {
    const lat = []; const marks = new Set([WARM, WARM + WIN, TOTAL - WIN]); const snaps = {};
    for (let i = 0; i < CHAINS; i++) {
      const item = newId('item');
      for (const [j, name] of path.entries()) {
        const g = i * path.length + j; if (marks.has(g)) snaps[g] = await tup();
        const t0 = performance.now();
        await goi([step('fixed_asset', tr(name), `uifdemo.step:pf${tag}${i}S${j}`, j ? `uifdemo.step:pf${tag}${i}S${j - 1}` : undefined, item)]);
        lat.push(performance.now() - t0);
      }
    }
    snaps.end = await tup();
    const body = lat.slice(WARM); const first = body.slice(0, WIN); const last = body.slice(-WIN);
    const tFirst = (snaps[WARM + WIN] - snaps[WARM]) / WIN, tLast = (snaps.end - snaps[TOTAL - WIN]) / WIN; const tGrow = tLast / Math.max(tFirst, 1);
    const growRaw = pct(last, 0.5) / Math.max(pct(first, 0.5), 1);
    const m = { median: pct(body, 0.5), tFirst, tLast, span: TOTAL - WIN - WARM };
    return { ...m, rows_read_per_call: { first: +tFirst.toFixed(2), last: +tLast.toFixed(2), grow: +tGrow.toFixed(2), slope: +rowsSlope(m).toFixed(4) },
      latency_ms: { p50: Math.round(pct(lat, 0.5)), p95: Math.round(pct(lat, 0.95)), max: Math.round(Math.max(...lat)), warmup_calls: WARM, window_calls: WIN,
        first_p50: Math.round(pct(first, 0.5)), last_p50: Math.round(pct(last, 0.5)), first_p95: Math.round(pct(first, 0.95)), last_p95: Math.round(pct(last, 0.95)), grow_raw: +growRaw.toFixed(2) } };
  };
  // Hai cái CHẶN (trung vị, số dòng đọc) và luật đo lại nằm ở _at14-verdict.mjs (thử không cần CSDL ở at14-verdict.test.mjs).
  const attempts = [await measure('')]; let v = verdict(attempts);
  if (v.retry) { attempts.push(await measure('R')); v = verdict(attempts); }
  out.attempts = attempts.map((x, n) => ({ rows_read_per_call: x.rows_read_per_call, latency_ms: x.latency_ms, fails: judgeAttempt(x, { retry: n > 0 }) }));
  const fin = out.attempts.at(-1); out.rows_read_per_call = fin.rows_read_per_call; out.latency_ms = fin.latency_ms; out.retried = out.attempts.length > 1;
  if (process.env.UIF_AT14_PLANT) out.plant = process.env.UIF_AT14_PLANT;
  if (process.env.UIF_AT14_OUT) writeFileSync(process.env.UIF_AT14_OUT, JSON.stringify(out, null, 2));
  if (out.retried) console.log(`UIF-C16.perf: lần đo 1 đỏ (${out.attempts[0].fails.join('; ')}) ⇒ đo lại 1 lần: ${v.fails.length ? 'vẫn đỏ' : 'qua'}`);
  assert.deepEqual(v.fails, [], `đỏ ở cả ${out.attempts.length} lần đo: ${v.fails.join(' | ')}`);
  // CHỈ GHI — tăng trễ theo giờ đồng hồ (grow_raw) và p95: lật theo tải máy dùng chung nên không chặn.

  // (3) chỉ mục ở kích thước đã nạp
  await c.query('ANALYZE document_links'); await c.query('ANALYZE document_versions'); await c.query('ANALYZE event_outbox');
  const tid = t1.id ?? t1.tenantId ?? t1; const doc = `uifdemo.step:pf${CHAINS - 1}S3`;
  const P = {
    'document_links theo from_ref': await plan('SELECT * FROM document_links WHERE tenant_id = $1 AND from_ref = $2', [tid, doc]),
    'document_links theo to_ref': await plan('SELECT * FROM document_links WHERE tenant_id = $1 AND to_ref = $2', [tid, doc]),
    'document_versions theo doc_ref': await plan('SELECT * FROM document_versions WHERE tenant_id = $1 AND doc_ref = $2', [tid, doc]),
    'event_outbox theo subject': await plan('SELECT * FROM event_outbox WHERE tenant_id = $1 AND subject = $2 ORDER BY seq', [tid, doc]),
  };
  const bad = Object.entries(P).filter(([, p]) => /"Node Type": "Seq Scan"/.test(p)).map(([n]) => n);
  out.index = { checked: Object.keys(P).length, seq_scan: bad };
  assert.deepEqual(bad, [], 'không có chỉ mục dùng được cho truy vấn (Seq Scan dù đã tắt seqscan)');

  // (4) meta: không bảng mới
  const tablesAfter = await tables(); out.tables = { before: tablesBefore, after: tablesAfter };
  assert.equal(tablesAfter, tablesBefore, 'ghi cả tải công bố tạo thêm bảng');
  const rows = (await c.query('SELECT count(*)::int n FROM document_versions WHERE tenant_id = $1', [tid])).rows[0].n;
  out.rows = { document_versions: rows };
  assert.ok(rows >= CHAINS * 7, 'chưa nạp đủ tải công bố');
  if (process.env.UIF_AT14_OUT) writeFileSync(process.env.UIF_AT14_OUT, JSON.stringify(out, null, 2));
});
