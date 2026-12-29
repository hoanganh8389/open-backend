#!/usr/bin/env node
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 10:01 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB16-R2 lát A (chủ chọn phương án 1 ngày 2026-12-28): kiểm tham chiếu Silk ĐÓNG KHI LỖI.
//   Một app KHÁC (không phải open-backend) dùng lại một Silk chuẩn thì ghi vào biên nhận `capability_learning.reused_assets` dạng
//   `<repo>:<id>@<version>#sha256:<digest>`. Công cụ này kiểm từng tham chiếu đó với catalog chuẩn docs/silk/index.json (ở một ref git đã ghim,
//   mặc định HEAD — app ghim lõi ở bản nào thì kiểm ở thẻ bản đó): id + repo có trong catalog, version khớp, digest = sha256 của tệp `.silk.md`
//   ở chính ref đó (bản app ghim; commit trong catalog là nơi nguồn của Silk resolve, có thể có trước tệp — xem Q009-28). Không có / sai ⇒ từ chối, không ghi nhận. Không tạo khuôn biên nhận mới (bizcity_capability_learning@1 giữ nguyên:
//   reused_assets vẫn là danh sách chuỗi); id trong catalog giữ dạng trần, dạng đầy đủ dựng từ `repo` + `id`.
//   Hai điểm chủ đã duyệt 2026-12-28 (05-DECISIONS Q009-28; trước là mặc định của điều phối): app dùng = open-kiot; ghim Silk = sha256 tệp `.silk.md` ở bản open-backend app ghim (ref --at).
//
//   node tools/silk-ref.mjs ref <id> [--at <ref>]                 in tham chiếu đầy đủ của một Silk (để chép vào biên nhận)
//   node tools/silk-ref.mjs check <tham chiếu>… [--at <ref>]      kiểm từng tham chiếu; thoát 1 nếu một cái sai
//   node tools/silk-ref.mjs receipt <tệp biên nhận> [--at <ref>]  kiểm mọi tham chiếu Silk trong reused_assets; thoát 1 nếu sai, hoặc không có cái nào
//   node tools/silk-ref.mjs pinned <thư mục ghim>             biên nhận NGOÀI đã ghim (docs/receipts/external/<repo>@<commit>/): sha256 tệp = SOURCE.json, rồi
//                                                              kiểm tham chiếu Silk ở SOURCE.coreRef (không --at; --at thắng; L-278); lệch một byte ⇒ thoát 1 (OB16-R2, 2026-12-29)
//   --json: in kết quả JSON. Chỉ đọc (git show / cat-file); commit ghim chưa có trong bản sao ⇒ từ chối kèm lệnh git fetch.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const INDEX_PATH = 'docs/silk/index.json';
export const INDEX_SCHEMA = 'bizcity_silk_index@1';
/** `<owner>/<repo>:<id>@<version>#sha256:<64 hex>` */
export const SILK_REF_RE = /^([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+):([a-z0-9][a-z0-9.-]*[a-z0-9])@(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)#sha256:([0-9a-f]{64})$/;

/** Parse a full Silk reference. Pure. Returns null when the text is not in the full form. */
export function parseSilkRef(text) {
  const m = SILK_REF_RE.exec(String(text));
  return m ? { repo: m[1], id: m[2], version: m[3], digest: m[4] } : null;
}

/** Whether a reused_assets entry claims to be a Silk of the catalog (starts with a catalog repo and ':') — such an entry must then be a valid full reference. */
export const claimsSilk = (entry, repos) => typeof entry === 'string' && [...repos].some((r) => entry.startsWith(`${r}:`));

export const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');
export const fullRef = (item, digest) => `${item.repo}:${item.id}@${item.version}#sha256:${digest}`;

/**
 * Check one reference against the index read at `at` (the open-backend version the consuming app pins). The digest is of the `.silk.md` file AT `at`:
 * the catalog's own `commit` is where the Silk's sources resolve and may predate the file (platform.i18n-locale-invariants: 663f935f has no .silk.md).
 * `readFile(ref, path)` returns the file bytes at that commit, or throws `{ code: 'COMMIT_MISSING' | 'FILE_MISSING' }`.
 * Fail-closed: anything not proven is a refusal with a reason code. Pure apart from `readFile`.
 */
export function checkSilkRef(text, index, readFile, at = 'HEAD') {
  const ref = parseSilkRef(text);
  if (!ref) return { ok: false, ref: text, code: 'SILK_REF_FORMAT', message: 'không đúng dạng <repo>:<id>@<version>#sha256:<digest>' };
  if (!index || index.schema_version !== INDEX_SCHEMA || !Array.isArray(index.items)) return { ok: false, ref: text, code: 'SILK_INDEX_INVALID', message: `catalog không phải ${INDEX_SCHEMA}` };
  const item = index.items.find((x) => x.id === ref.id && x.repo === ref.repo);
  if (!item) return { ok: false, ref: text, code: 'SILK_UNKNOWN', message: `không có Silk ${ref.repo}:${ref.id} trong catalog` };
  if (item.version !== ref.version) return { ok: false, ref: text, code: 'SILK_VERSION_MISMATCH', message: `catalog có ${item.version}, tham chiếu ghi ${ref.version}` };
  if (!/^[0-9a-f]{40}$/.test(String(item.commit ?? '')) || typeof item.path !== 'string') return { ok: false, ref: text, code: 'SILK_PIN_MISSING', message: 'mục catalog thiếu commit / path ghim' };
  let bytes;
  try { bytes = readFile(at, item.path); } catch (e) {
    const code = e?.code === 'COMMIT_MISSING' ? 'SILK_COMMIT_MISSING' : 'SILK_FILE_MISSING';
    return { ok: false, ref: text, code, message: code === 'SILK_COMMIT_MISSING' ? `ref ${at} chưa có trong bản sao — git fetch origin ${at}` : `không có ${item.path} ở ${at}` };
  }
  const actual = sha256(bytes);
  if (actual !== ref.digest) return { ok: false, ref: text, code: 'SILK_DIGEST_MISMATCH', message: `sha256 của ${item.path} ở ${at} là ${actual}` };
  return { ok: true, ref: text, id: item.id, version: item.version, at, path: item.path, digest: actual };
}

/**
 * Check every Silk reference in a capability-learning receipt (`capability_learning.reused_assets`, or a bare fragment).
 * Entries that do not claim a catalog repo are other kinds of asset and are listed as `other`, not checked. A receipt with no valid Silk reference fails.
 */
export function checkReceipt(receipt, index, readFile, at = 'HEAD') {
  const frag = receipt?.capability_learning ?? receipt;
  const assets = Array.isArray(frag?.reused_assets) ? frag.reused_assets : null;
  if (!assets) return { ok: false, code: 'RECEIPT_NO_REUSED_ASSETS', results: [], other: [] };
  const repos = new Set((index?.items ?? []).map((x) => x.repo));
  const results = []; const other = [];
  for (const a of assets) (claimsSilk(a, repos) || parseSilkRef(a) ? results.push(checkSilkRef(a, index, readFile, at)) : other.push(a));
  const ok = results.length > 0 && results.every((r) => r.ok);
  return { ok, code: ok ? null : results.length ? 'RECEIPT_SILK_REFUSED' : 'RECEIPT_NO_SILK', results, other };
}

/**
 * Check a pinned copy of an external receipt: `SOURCE.json` names the source repo, commit, file and sha256. The copy's bytes must hash to that
 * sha256 (`PIN_HASH_MISMATCH` otherwise), and its Silk references must pass `checkReceipt` at `coreRef`.
 */
// [2026-12-29 03:40 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB16-R2: kiểm biên nhận ngoài đã ghim, đóng khi lỗi
export function checkPinned(dir, index, readFile, at) {
  let src;
  try { src = JSON.parse(readFileSync(path.join(dir, 'SOURCE.json'), 'utf8')); } catch { return { ok: false, code: 'PIN_SOURCE_MISSING' }; }
  for (const k of ['repo', 'commit', 'file', 'sha256', 'coreRef']) if (typeof src[k] !== 'string' || !src[k]) return { ok: false, code: 'PIN_SOURCE_INVALID', field: k };
  if (!/^[0-9a-f]{40}$/.test(src.commit) || !/^[0-9a-f]{64}$/.test(src.sha256)) return { ok: false, code: 'PIN_SOURCE_INVALID', field: 'commit/sha256' };
  let bytes;
  try { bytes = readFileSync(path.join(dir, src.file)); } catch { return { ok: false, code: 'PIN_FILE_MISSING', source: src }; }
  const actual = sha256(bytes);
  if (actual !== src.sha256) return { ok: false, code: 'PIN_HASH_MISMATCH', expected: src.sha256, actual, source: src };
  let receipt;
  try { receipt = JSON.parse(bytes.toString('utf8')); } catch { return { ok: false, code: 'PIN_FILE_INVALID', source: src }; }
  const r = checkReceipt(receipt, index, readFile, at);
  return { ...r, source: src, sha256: actual };
}

// [2026-12-29 11:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-278: `pinned` không --at phải kiểm ở SOURCE.coreRef (bản lõi app ghim), không phải HEAD
/** The core ref a pinned directory names (`SOURCE.coreRef`), or null when SOURCE.json is unreadable or has none. Pure read. */
export function pinnedCoreRef(dir) {
  try { const c = JSON.parse(readFileSync(path.join(dir, 'SOURCE.json'), 'utf8')).coreRef; return typeof c === 'string' && c ? c : null; } catch { return null; }
}

/** Git-backed reader for a checkout at `root`: index at `at`, files at the pinned commit. Read-only. */
export function gitSource(root = ROOT, at = 'HEAD') {
  const git = (args) => execFileSync('git', ['-C', root, ...args], { maxBuffer: 64 << 20, stdio: ['ignore', 'pipe', 'pipe'] });
  const has = (obj) => { try { git(['cat-file', '-e', obj]); return true; } catch { return false; } };
  return {
    index: () => JSON.parse(git(['show', `${at}:${INDEX_PATH}`]).toString('utf8')),
    readFile: (commit, p) => {
      if (!has(`${commit}^{commit}`)) throw Object.assign(new Error('commit missing'), { code: 'COMMIT_MISSING' });
      if (!has(`${commit}:${p}`)) throw Object.assign(new Error('file missing'), { code: 'FILE_MISSING' });
      return git(['show', `${commit}:${p}`]);
    },
  };
}

function main(argv) {
  const json = argv.includes('--json');
  const atI = argv.indexOf('--at');
  // [2026-12-29 09:20 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-277: bỏ cặp --at chỉ khi có --at; trước đây atI = -1 ⇒ i !== atI + 1 loại argv[0] (lệnh) ⇒ mọi lệnh không --at in cách dùng, thoát 2
  const rest = argv.filter((a, i) => a !== '--json' && (atI < 0 || (i !== atI && i !== atI + 1)));
  const [cmd, ...args] = rest;
  // [2026-12-29 11:06 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-278: --at thắng; không có --at thì `pinned` lấy SOURCE.coreRef (thiếu ⇒ HEAD, checkPinned sẽ từ chối PIN_SOURCE_INVALID)
  const at = atI >= 0 ? argv[atI + 1] : (cmd === 'pinned' && args[0] && pinnedCoreRef(args[0])) || 'HEAD';
  const src = gitSource(ROOT, at);
  let index;
  try { index = src.index(); } catch { console.error(`silk-ref: không đọc được ${INDEX_PATH} ở ${at}`); return 2; }
  const out = (o, line) => { console.log(json ? JSON.stringify(o, null, 2) : line); };
  if (cmd === 'ref' && args[0]) {
    const item = index.items.find((x) => x.id === args[0]);
    if (!item) { console.error(`silk-ref: không có Silk ${args[0]} trong catalog ở ${at}`); return 1; }
    let bytes;
    try { bytes = src.readFile(at, item.path); } catch (e) { console.error(`silk-ref: ${e.code === 'COMMIT_MISSING' ? `ref ${at} chưa có — git fetch origin ${at}` : `không có ${item.path} ở ${at}`}`); return 1; }
    const r = fullRef(item, sha256(bytes));
    out({ ref: r, path: item.path, at }, r);
    return 0;
  }
  if (cmd === 'check' && args.length) {
    const results = args.map((a) => checkSilkRef(a, index, src.readFile, at));
    out({ at, results }, results.map((r) => (r.ok ? `ĐẠT  ${r.ref}` : `TỪ CHỐI ${r.code}  ${r.ref} — ${r.message}`)).join('\n'));
    return results.every((r) => r.ok) ? 0 : 1;
  }
  if (cmd === 'receipt' && args[0]) {
    let receipt;
    try { receipt = JSON.parse(readFileSync(args[0], 'utf8')); } catch { console.error(`silk-ref: không đọc được biên nhận ${args[0]}`); return 2; }
    const r = checkReceipt(receipt, index, src.readFile, at);
    out({ at, ...r }, [...r.results.map((x) => (x.ok ? `ĐẠT  ${x.ref}` : `TỪ CHỐI ${x.code}  ${x.ref} — ${x.message}`)), ...r.other.map((o) => `khác (không kiểm) ${o}`), `silk-ref: ${r.ok ? 'ĐẠT' : `TỪ CHỐI (${r.code})`} · ${r.results.filter((x) => x.ok).length}/${r.results.length} tham chiếu Silk · catalog ở ${at}`].join('\n'));
    return r.ok ? 0 : 1;
  }
  if (cmd === 'pinned' && args[0]) {
    const r = checkPinned(args[0], index, src.readFile, at);
    out({ at, ...r }, `silk-ref pinned ${args[0]}: ${r.ok ? 'ĐẠT' : `TỪ CHỐI (${r.code}${r.expected ? ` · ghim ${r.expected.slice(0, 12)} ≠ tệp ${r.actual.slice(0, 12)}` : ''})`} · catalog ở ${at}`);
    return r.ok ? 0 : 1;
  }
  console.error('dùng: node tools/silk-ref.mjs ref <id> | check <tham chiếu>… | receipt <tệp> | pinned <thư mục> [--at <ref>] [--json]');
  return 2;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) process.exitCode = main(process.argv.slice(2));
