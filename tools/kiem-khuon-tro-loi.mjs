#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-31 04:00 PM Johnny Chu - Chu Hoàng Anh] OB-L2 L-341 — bắt rẻ (vài ms) luật "không vendor lõi" của AT-01 (packages/server/test/at01-tarball-app.test.mjs):
//   mọi tệp của khuôn tarball-app (trừ node_modules) không nhắc `../../` hay đường mã lõi của monorepo, kể cả trong chú thích.
//   AT-01 chỉ chạy khi có tarball đã đóng (chậm, ngoài cổng) ⇒ trước đây một stamp trong README làm main đỏ mà cổng vẫn ĐẠT.
//   node tools/kiem-khuon-tro-loi.mjs [--dir <thư mục khuôn>]     Thoát: 0 ĐẠT · 1 KHÔNG ĐẠT
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const i = process.argv.indexOf('--dir');
const dir = i >= 0 ? path.resolve(process.argv[i + 1]) : path.join(ROOT, 'templates', 'tarball-app');
const LUAT = /\.\.\/\.\.\/|packages\/(platform|server|module-sdk)\//; // giống hệt AT-01
const walk = (d, out = []) => { for (const e of readdirSync(d, { withFileTypes: true })) { if (e.name === 'node_modules') continue; const p = path.join(d, e.name); if (e.isDirectory()) walk(p, out); else out.push(p); } return out; };

const sai = [];
for (const f of walk(dir)) {
  readFileSync(f, 'utf8').split(/\r?\n/).forEach((l, n) => { if (LUAT.test(l)) sai.push(`${path.relative(dir, f).split(path.sep).join('/')}:${n + 1} ${l.trim().slice(0, 160)}`); });
}
for (const s of sai) console.log(`  ✗ ${s}`);
if (sai.length) console.log('  Cách sửa: khuôn được chép ra repo riêng — đừng nhắc đường mã lõi hay ../../ (kể cả trong chú thích / stamp); nói tên test bằng chữ.');
console.log(`kiem-khuon-tro-loi: ${path.relative(ROOT, dir).split(path.sep).join('/') || dir} · ${sai.length} chỗ — ${sai.length ? 'KHÔNG ĐẠT' : 'ĐẠT'}`);
process.exit(sai.length ? 1 : 0);
