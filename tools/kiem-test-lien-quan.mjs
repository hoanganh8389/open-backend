#!/usr/bin/env node
// [2027-01-01 10:46 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — máy kiểm cổng (mức báo trước, chủ duyệt: mỗi lần merge chạy test liên quan, đủ mọi tệp khi phát hành):
//   chạy các tệp test liên quan tới thay đổi từ <gốc> (bizcity-test run --select --shadow-since <gốc> --impact), in số chọn / hoãn / hỏng / thời gian.
// Dùng: node tools/kiem-test-lien-quan.mjs --base <ref> [--repo <thư mục>] [--config bizcity.test.json] [--chay [--workers 1]]
// [2027-01-02 05:08 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 (OB-L0 2027-01-02) — mặc định CHỈ lập kế hoạch: in chọn / hoãn và tệp, không spawn test, thoát 3.
//   Trong cổng, mục này đã chạy 303 tệp trong 4736 s cho PR nhỏ #1430 (chọn quá rộng). --chay chạy thật các tệp được chọn (đo tay); cổng không truyền --chay.
// Thoát (có --chay): 0 mọi tệp được chọn xanh (phần hoãn CHƯA BIẾT — không phải PASS đủ) · 1 có tệp được chọn hỏng · 2 không chạy được · không --chay: 3 (chỉ kế hoạch)
//        3 đề xuất chạy đủ (thay đổi toàn cục / không chắc): không chạy trong cổng — cổng ghi CHƯA CHẠY ở ô báo (không SKIP, không ĐẠT); bộ đủ chạy lúc phát hành (G19, L-423).
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BT = path.join(ROOT, 'packages', 'testing', 'bin', 'bizcity-test.mjs');
const arg = (k, d) => { const i = process.argv.indexOf(k); return i >= 0 ? process.argv[i + 1] : d; };

const base = arg('--base');
const repo = path.resolve(arg('--repo', ROOT));
const config = arg('--config', 'bizcity.test.json');
const workers = arg('--workers', '1');
const chay = process.argv.includes('--chay');
if (!base) { console.error('kiem-test-lien-quan: cần --base <ref> (gốc so sánh)'); process.exit(2); }

const env = { ...process.env }; delete env.NODE_TEST_CONTEXT; // chạy dưới node --test: lượt con vẫn phải tự báo kết quả
const bt = (...a) => spawnSync(process.execPath, [BT, ...a], { cwd: repo, env, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
const tail = (r, n = 12) => `${r.stdout ?? ''}${r.stderr ?? ''}`.trim().split(/\r?\n/).slice(-n).map((l) => `  ${l.slice(0, 240)}`).join('\n');

const t0 = Date.now();
const p = bt('plan', '--config', config, '--shadow-since', base, '--impact', '--json');
if (p.status !== 0) { console.log(`kiem-test-lien-quan: không lập được kế hoạch (bizcity-test plan thoát ${p.status})\n${tail(p)}`); process.exit(2); }
const plan = JSON.parse(p.stdout);
const s = plan.shadow;
const total = plan.files.length;
const tPlan = Date.now() - t0;
if (!s || s.fallback === 'full' || !s.confident) {
  const why = s?.global?.length ? `thay đổi toàn cục: ${s.global.slice(0, 3).map((g) => `${g.file} (${g.why})`).join(', ')}` : !s ? 'không có đề xuất' : !s.confident ? 'đề xuất không chắc' : 'đề xuất chạy đủ';
  console.log(`kiem-test-lien-quan: đề xuất chạy đủ ${total} tệp — ${why} · phân tích ${tPlan} ms`);
  // [2027-01-01 10:55 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 (OB-L0 chốt (b)) — dòng cuối là nhãn cổng in ở ô báo (thoát 3 ⇒ "CHƯA CHẠY", không phải SKIP / ĐẠT)
  console.log(`kiem-test-lien-quan: chưa chạy: ${s?.global?.length ? 'thay đổi toàn cục' : 'đề xuất không chắc'}, cần bộ đầy đủ (${total} tệp) — chạy ở kiem-ban-phat-hanh qua biên nhận G19`);
  process.exit(3);
}
const chosen = s.impacted.map((i) => i.file);
console.log(`kiem-test-lien-quan: chọn ${chosen.length} · hoãn ${s.deferred} / ${total} tệp (từ ${base.slice(0, 12)}) · phân tích ${tPlan} ms`);
for (const f of chosen.slice(0, 15)) console.log(`  chạy ${f}`);
if (chosen.length > 15) console.log(`  … và ${chosen.length - 15} tệp nữa`);
// [2027-01-02 05:08 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-424 — không --chay ⇒ dừng ở kế hoạch (dòng cuối = nhãn cổng CHƯA CHẠY, ô báo)
if (!chay) {
  console.log(`kiem-test-lien-quan: chưa chạy: chỉ lập kế hoạch (chọn ${chosen.length} · hoãn ${s.deferred} / ${total} tệp) — cổng không chạy test cho tới khi bộ chọn hẹp lại (L-424)`);
  process.exit(3);
}

const root = mkdtempSync(path.join(tmpdir(), 'kiem-test-lien-quan-')); // bằng chứng lượt chạy ngoài repo
const t1 = Date.now();
const r = bt('run', '--config', config, '--workers', workers, '--shadow-since', base, '--impact', '--select', '--root', root);
const secs = Math.round((Date.now() - t1) / 1000);
const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
// Dòng vấn đề của bizcity-test: "  <MÃ> <tệp>: …"; FILES_DEFERRED là phần hoãn, không phải hỏng.
const bad = [...new Set(out.split(/\r?\n/).map((l) => /^ {2}([A-Z_]+) (\S+?):/.exec(l)).filter((m) => m && m[1] !== 'FILES_DEFERRED').map((m) => m[2]))];
rmSync(root, { recursive: true, force: true });
const verdict = out.split(/\r?\n/).find((l) => /· files \d+\/\d+/.test(l)) ?? '';
if (r.status === 0 || r.status === 3) {
  console.log(`  ${verdict.trim()}`);
  console.log(`kiem-test-lien-quan: chọn ${chosen.length} · hoãn ${s.deferred} · hỏng 0 · thời gian ${secs} s — tệp được chọn xanh; phần hoãn chưa biết (không phải PASS đủ)`);
  process.exit(0);
}
if (r.status === 1) {
  for (const f of bad.slice(0, 20)) console.log(`  hỏng ${f}`);
  console.log(`  ${verdict.trim()}`);
  console.log(`kiem-test-lien-quan: chọn ${chosen.length} · hoãn ${s.deferred} · hỏng ${bad.length} · thời gian ${secs} s — KHÔNG ĐẠT`);
  process.exit(1);
}
console.log(`kiem-test-lien-quan: bizcity-test run thoát ${r.status} sau ${secs} s — không chạy được\n${tail(r)}`);
process.exit(2);
