#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// @bizcity-layer platform
// [2026-12-31 07:51 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-385 — thứ tự `build` ở package.json gốc phải theo phụ thuộc workspace: mỗi gói build SAU mọi gói
//   workspace nó phụ thuộc (đọc từ package.json của từng gói). #1350 cho server import @bizcity/catalog mà `build` vẫn dựng server trước catalog ⇒ cây sạch
//   (không có dist) gãy TS2307; cây đã có catalog/dist cũ thì vẫn qua nên cổng không thấy. Máy kiểm này đọc chuỗi, không build (vài ms).
//   node tools/kiem-thu-tu-build.mjs              kiểm repo này
//   node tools/kiem-thu-tu-build.mjs --self-test  kiểm chính bộ kiểm trên dữ liệu mẫu (thứ tự sai phải bị bắt)
//   Thoát: 0 ĐẠT · 1 KHÔNG ĐẠT · 2 không đọc được package.json / script.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/** Tên gói theo thứ tự `pnpm --filter <tên> run build` trong chuỗi script. */
export function thuTuTrongScript(script) {
  return [...String(script ?? '').matchAll(/pnpm\s+(?:-r\s+)?--filter\s+(\S+)\s+(?:run\s+)?build\b/g)].map((m) => m[1]);
}

/**
 * Lỗi thứ tự: `goi` là map tên ⇒ { build: có script build không, deps: tên gói workspace nó phụ thuộc }.
 * Gói A trong chuỗi phụ thuộc gói workspace B có script build ⇒ B phải có trong chuỗi và đứng trước A.
 */
export function kiemThuTu(script, goi) {
  const seq = thuTuTrongScript(script);
  const loi = [];
  seq.forEach((ten, i) => {
    if (!goi[ten]) { loi.push(`${ten}: không phải gói workspace`); return; }
    for (const dep of goi[ten].deps) {
      if (!goi[dep]?.build) continue;
      const j = seq.indexOf(dep);
      if (j < 0) loi.push(`${ten} phụ thuộc ${dep} nhưng \`build\` không dựng ${dep}`);
      else if (j > i) loi.push(`${ten} phụ thuộc ${dep} nhưng \`build\` dựng ${ten} trước ${dep} — chuyển ${dep} lên trước ${ten}`);
    }
  });
  return { seq, loi };
}

function docWorkspace() {
  const goi = {};
  for (const nhom of ['packages', 'examples']) {
    const thu = path.join(ROOT, nhom);
    if (!existsSync(thu)) continue;
    for (const d of readdirSync(thu)) {
      const f = path.join(thu, d, 'package.json');
      if (!existsSync(f)) continue;
      const p = JSON.parse(readFileSync(f, 'utf8'));
      if (!p.name) continue;
      const all = { ...p.dependencies, ...p.devDependencies, ...p.peerDependencies };
      goi[p.name] = { build: Boolean(p.scripts?.build), deps: Object.keys(all) };
    }
  }
  for (const g of Object.values(goi)) g.deps = g.deps.filter((d) => goi[d]);
  return goi;
}

function selfTest() {
  const goi = {
    a: { build: true, deps: [] }, b: { build: true, deps: ['a'] }, c: { build: true, deps: ['a', 'b'] }, d: { build: false, deps: ['c'] },
  };
  const run = (s) => s.map((x) => `pnpm --filter ${x} run build`).join(' && ');
  const ca = [
    ['đúng thứ tự', run(['a', 'b', 'c']), 0],
    ['c trước b (như #1350: server trước catalog)', run(['a', 'c', 'b']), 1],
    ['thiếu a', run(['b', 'c']), 2],
    ['gói lạ', run(['a', 'x']), 1],
  ];
  let hong = 0;
  for (const [ten, s, mong] of ca) {
    const n = kiemThuTu(s, goi).loi.length;
    const ok = n === mong;
    if (!ok) hong += 1;
    console.log(`${ok ? '✓' : '✗'} ${ten}: ${n} lỗi (mong ${mong})`);
  }
  if (thuTuTrongScript('pnpm --filter @x/y run build && pnpm --filter @x/z build').join() !== '@x/y,@x/z') { hong += 1; console.log('✗ đọc chuỗi script'); }
  console.log(hong ? `kiem-thu-tu-build --self-test: KHÔNG ĐẠT (${hong})` : 'kiem-thu-tu-build --self-test: ĐẠT');
  process.exit(hong ? 1 : 0);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  if (process.argv.includes('--self-test')) selfTest();
  let script;
  try { script = JSON.parse(readFileSync(path.join(ROOT, 'package.json'), 'utf8')).scripts?.build; } catch (e) { console.error(`kiem-thu-tu-build: không đọc được package.json gốc — ${e.message}`); process.exit(2); }
  if (!script) { console.error('kiem-thu-tu-build: package.json gốc không có script `build`'); process.exit(2); }
  const { seq, loi } = kiemThuTu(script, docWorkspace());
  for (const l of loi) console.log(`✗ ${l}`);
  console.log(loi.length
    ? `kiem-thu-tu-build: KHÔNG ĐẠT — ${loi.length} lỗi thứ tự trong \`build\` (${seq.join(' → ')}). Cách sửa: đổi thứ tự \`pnpm --filter … run build\` ở package.json gốc theo phụ thuộc.`
    : `kiem-thu-tu-build: ĐẠT — ${seq.length} gói theo đúng phụ thuộc (${seq.join(' → ')})`);
  process.exit(loi.length ? 1 : 0);
}
