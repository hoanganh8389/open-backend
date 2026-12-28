// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-28 06:31 PM Johnny Chu - Chu Hoàng Anh] CER-A3 (PHASE-009 doc 63 §6 A3, APR100 F1 phần đóng gói) — `bizcity module pack | verify`.
//   Đóng một thư mục module thành .tgz tất định + SHA256SUMS + SBOM (CycloneDX 1.5) + biên nhận `bizcity_module_artifact@1`, dùng lại đường phát hành của lõi
//   (release-check.mjs: sha256, sha512Integrity, tarEntries / tarListing, sumsText / parseSums). Băm mã = cùng phép băm `hashModuleDir`
//   (@bizcity/platform/core/module-registry) trên thư mục đã giải nén: đường dẫn tương đối sắp theo byte, `rel \0 độ dài \0 nội dung` ⇒ `sha256:<hex>` —
//   đó là `artifact.sha256` của manifest 1.x (CER-A1) và `module_registry.build_hash`. Không ký (Q009-24), không đăng (không có lệnh publish).
//   Không chạy mã module, không giải nén ra đĩa: `verify` đọc tar trong bộ nhớ và từ chối trước mọi thứ khác: sửa byte, thoát đường dẫn, liên kết,
//   script cài đặt, node_modules.
import { createHash } from 'node:crypto';
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { parseSums, SBOM, sha256, sha512Integrity, SUMS, sumsText, tarEntries, tarListing } from './release-check.mjs';

export const MODULE_ARTIFACT_SCHEMA = 'bizcity_module_artifact@1';
export const RECEIPT = 'module-artifact.json';
export { SBOM, SUMS };
const MANIFEST = 'bizcity.module.json';
const ROOT = 'package/';
const SEMVER = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/;
const COMMIT = /^[0-9a-f]{40}$/;
/** Hook vòng đời npm chạy lúc cài — một module không được mang (cài module không bao giờ chạy mã của nó). */
export const INSTALL_SCRIPTS = ['preinstall', 'install', 'postinstall', 'preprepare', 'prepare', 'postprepare', 'prepublish'];

const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);

/** Băm mã module — cùng thuật toán `hashModuleDir`, trên danh sách { rel, body } (không cần ra đĩa). */
export function codeDigest(files) {
  const h = createHash('sha256');
  for (const f of [...files].sort((a, b) => cmp(a.rel, b.rel))) h.update(f.rel).update('\0').update(String(f.body.length)).update('\0').update(f.body);
  return `sha256:${h.digest('hex')}`;
}

/** Lỗi của một đường dẫn tương đối trong gói (thoát ra ngoài, tuyệt đối, ký tự lạ, node_modules). Rỗng = dùng được. */
export function relPathError(rel) {
  if (!rel) return 'đường dẫn rỗng';
  if (rel.includes('\\') || rel.includes('\0')) return `${rel}: có ký tự \\ hoặc NUL`;
  if (rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) return `${rel}: đường dẫn tuyệt đối`;
  const segs = rel.split('/');
  if (segs.some((s) => s === '..')) return `${rel}: thoát khỏi thư mục module (..)`;
  if (segs.some((s) => s === '' || s === '.')) return `${rel}: đoạn đường dẫn rỗng hoặc "."`;
  if (segs.includes('node_modules')) return `${rel}: node_modules không được đóng vào gói module`;
  return null;
}

/** Luật nội dung chung cho pack và verify: manifest đọc được, đúng hợp đồng, không tự mang `artifact`; package.json (nếu có) không có script cài. */
function contentErrors(byRel) {
  const errs = [];
  let manifest = null;
  const mbuf = byRel.get(MANIFEST);
  if (!mbuf) errs.push(`thiếu ${MANIFEST}`);
  else {
    try { manifest = JSON.parse(mbuf.toString('utf8')); } catch (e) { errs.push(`${MANIFEST} không đọc được: ${e.message}`); }
    if (manifest) {
      if (manifest.contract !== 'bizcity_module@1') errs.push(`${MANIFEST}: contract "${manifest.contract}" phải là bizcity_module@1`);
      if (typeof manifest.key !== 'string' || !/^[a-z][a-z0-9-]*$/.test(manifest.key)) errs.push(`${MANIFEST}: key "${manifest.key}" sai khuôn`);
      if (typeof manifest.version !== 'string' || !SEMVER.test(manifest.version)) errs.push(`${MANIFEST}: version "${manifest.version}" phải là semver`);
      // artifact mô tả chính gói ⇒ không thể nằm trong gói (băm sẽ tự chứa mình); nó ở biên nhận / khoá của host.
      if (manifest.artifact !== undefined) errs.push(`${MANIFEST}: có "artifact" — mô tả gói nằm ở ${RECEIPT} / khoá của host, không nằm trong gói`);
    }
  }
  const pbuf = byRel.get('package.json');
  if (pbuf) {
    let pj = null;
    try { pj = JSON.parse(pbuf.toString('utf8')); } catch (e) { errs.push(`package.json không đọc được: ${e.message}`); }
    const bad = INSTALL_SCRIPTS.filter((s) => pj?.scripts && Object.hasOwn(pj.scripts, s));
    if (bad.length) errs.push(`package.json: script cài đặt ${bad.join(', ')} — cài module không chạy mã của nó`);
  }
  return { errs, manifest };
}

/** Đọc thư mục module: tệp thường, sắp xếp; liên kết / node_modules / mục lạ ⇒ lỗi (không đi theo liên kết). */
function readModuleDir(dir) {
  const files = []; const errs = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      const rel = path.relative(dir, p).split(path.sep).join('/');
      if (e.isSymbolicLink()) errs.push(`${rel}: liên kết tượng trưng — gói module chỉ chứa tệp thật`);
      else if (e.isDirectory()) { if (e.name === 'node_modules') errs.push(`${rel}: node_modules không được đóng vào gói module`); else walk(p); }
      else if (e.isFile()) { const bad = relPathError(rel); if (bad) errs.push(bad); else files.push({ rel, body: readFileSync(p) }); }
      else errs.push(`${rel}: không phải tệp thường`);
    }
  };
  walk(dir);
  return { files: files.sort((a, b) => cmp(a.rel, b.rel)), errs };
}

// ── tar ustar tất định (mtime 0, uid/gid 0, mode 0644, chỉ tệp) ──────────────────────────────
function field(h, off, len, s) { Buffer.from(s, 'utf8').copy(h, off, 0, len); }
const octal = (n, len) => n.toString(8).padStart(len - 1, '0') + '\0';
function splitName(name) {
  if (Buffer.byteLength(name) <= 100) return { name, prefix: '' };
  for (let i = name.lastIndexOf('/'); i > 0; i = name.lastIndexOf('/', i - 1)) {
    const prefix = name.slice(0, i); const rest = name.slice(i + 1);
    if (Buffer.byteLength(prefix) <= 155 && Buffer.byteLength(rest) <= 100) return { name: rest, prefix };
  }
  throw new Error(`${name}: đường dẫn quá dài cho ustar (≤ 155 + 100 byte)`);
}
function tarHeaderOf(name, size) {
  const h = Buffer.alloc(512);
  const n = splitName(name);
  field(h, 0, 100, n.name);
  field(h, 100, 8, octal(0o644, 8)); field(h, 108, 8, octal(0, 8)); field(h, 116, 8, octal(0, 8));
  field(h, 124, 12, octal(size, 12)); field(h, 136, 12, octal(0, 12));
  h.fill(0x20, 148, 156);
  field(h, 156, 1, '0');
  field(h, 257, 6, 'ustar\0'); field(h, 263, 2, '00');
  field(h, 345, 155, n.prefix);
  let sum = 0; for (const b of h) sum += b;
  field(h, 148, 8, sum.toString(8).padStart(6, '0') + '\0 ');
  return h;
}
/** Tar ustar của các tệp dưới `package/`, rồi gzip mức 9 với byte hệ điều hành cố định (255) ⇒ cùng tệp vào, cùng byte ra trên mọi máy. */
export function deterministicTgz(files) {
  const parts = [];
  for (const f of files) {
    parts.push(tarHeaderOf(ROOT + f.rel, f.body.length), f.body);
    const pad = (512 - (f.body.length % 512)) % 512;
    if (pad) parts.push(Buffer.alloc(pad));
  }
  parts.push(Buffer.alloc(1024));
  const gz = gzipSync(Buffer.concat(parts), { level: 9 });
  gz[9] = 255; // OS trong đầu gzip (không thuộc CRC): zlib ghi khác nhau theo nền tảng
  return gz;
}

// ── SBOM của module ──────────────────────────────────────────────────────────────────
const purlOf = (name, version) => `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${version}`;
/** CycloneDX 1.5 cho một module: thành phần = thư viện khai (`libraries[]`), module khai cần (`requires.modules`), phụ thuộc npm của package.json (nếu có). Không ghi giờ. */
export function moduleSbom(manifest, pkg) {
  const self = `bizcity-module:${manifest.id ?? manifest.key}@${manifest.version}`;
  const comps = [];
  for (const l of manifest.libraries ?? []) {
    if (typeof l?.id !== 'string') continue;
    comps.push({ type: 'data', 'bom-ref': `bizcity-library:${l.id}${l.version ? `@${l.version}` : ''}`, name: l.id, ...(l.version ? { version: l.version } : {}),
      ...(l.contentHash ? { hashes: [{ alg: 'SHA-256', content: l.contentHash.replace(/^sha256:/, '') }] } : {}) });
  }
  for (const [key, range] of Object.entries(manifest.requires?.modules ?? {})) {
    comps.push({ type: 'library', 'bom-ref': `bizcity-module:${key}@${range}`, name: key, version: String(range), scope: 'required' });
  }
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies']) {
    for (const [dep, spec] of Object.entries(pkg?.[field] ?? {})) {
      comps.push({ type: 'library', 'bom-ref': purlOf(dep, spec), name: dep, version: String(spec), purl: purlOf(dep, spec), scope: field === 'dependencies' ? 'required' : 'optional' });
    }
  }
  const seen = new Set();
  const uniq = comps.filter((c) => (seen.has(c['bom-ref']) ? false : seen.add(c['bom-ref']))).sort((a, b) => cmp(a['bom-ref'], b['bom-ref']));
  return {
    bomFormat: 'CycloneDX', specVersion: '1.5', version: 1,
    metadata: { component: { type: 'library', 'bom-ref': self, name: manifest.id ?? manifest.key, version: manifest.version } },
    components: uniq,
    dependencies: [{ ref: self, dependsOn: uniq.map((c) => c['bom-ref']) }],
  };
}

/**
 * `bizcity module pack <dir>`: kiểm thư mục (tệp thật, không liên kết, không node_modules, không script cài, manifest đọc được và không mang `artifact`),
 * rồi ghi vào `out`: `<key>-<version>.tgz`, `sbom.cdx.json`, `module-artifact.json` (bizcity_module_artifact@1: artifact { file, sha256, integrity, sourceCommit? })
 * và `SHA256SUMS` của ba tệp đó. Lỗi ⇒ trả `errors`, không ghi gì.
 */
export function packModule(dir, { out, sourceCommit } = {}) {
  const abs = path.resolve(dir);
  if (!existsSync(abs) || !statSync(abs).isDirectory()) return { dir: abs, errors: [`${abs}: không phải thư mục module`] };
  if (lstatSync(abs).isSymbolicLink()) return { dir: abs, errors: [`${abs}: thư mục module là liên kết tượng trưng`] };
  if (sourceCommit !== undefined && !COMMIT.test(sourceCommit)) return { dir: abs, errors: [`--source-commit "${sourceCommit}" phải là commit git đủ 40 ký tự hex`] };
  const { files, errs } = readModuleDir(abs);
  const byRel = new Map(files.map((f) => [f.rel, f.body]));
  const content = contentErrors(byRel);
  const errors = [...errs, ...content.errs];
  if (errors.length) return { dir: abs, errors };
  const m = content.manifest;
  let pkg = null;
  if (byRel.has('package.json')) pkg = JSON.parse(byRel.get('package.json').toString('utf8'));
  const tgz = deterministicTgz(files);
  const file = `${m.key}-${m.version}.tgz`;
  const sbomText = JSON.stringify(moduleSbom(m, pkg), null, 2) + '\n';
  const artifact = { file, sha256: codeDigest(files), integrity: sha512Integrity(tgz), ...(sourceCommit ? { sourceCommit } : {}) };
  const receipt = { schema: MODULE_ARTIFACT_SCHEMA, module: { ...(m.id ? { id: m.id } : {}), key: m.key, version: m.version }, artifact,
    files: files.length, sbom: { file: SBOM, format: 'CycloneDX 1.5', sha256: sha256(Buffer.from(sbomText)) }, signed: false };
  const receiptText = JSON.stringify(receipt, null, 2) + '\n';
  const target = path.resolve(out ?? path.join(process.cwd(), `${m.key}-${m.version}-pack`));
  mkdirSync(target, { recursive: true });
  writeFileSync(path.join(target, file), tgz);
  writeFileSync(path.join(target, SBOM), sbomText);
  writeFileSync(path.join(target, RECEIPT), receiptText);
  const sums = [{ file, sha256: sha256(tgz) }, { file: RECEIPT, sha256: sha256(Buffer.from(receiptText)) }, { file: SBOM, sha256: receipt.sbom.sha256 }].sort((a, b) => cmp(a.file, b.file));
  writeFileSync(path.join(target, SUMS), sumsText(sums));
  return { dir: abs, out: target, module: receipt.module, artifact, files: files.length, written: [file, SBOM, RECEIPT, SUMS], errors: [] };
}

/** Kiểm một .tgz module trong bộ nhớ. Trả { errors, digest, manifest, files }. */
function inspectTgz(buf, label) {
  const errors = [];
  let tar;
  try { tar = gunzipSync(buf); } catch (e) { return { errors: [`${label}: không giải nén được (${e.message})`] }; }
  const seen = new Set();
  for (const e of tarListing(tar)) {
    if (e.type !== '0' && e.type !== '5') { errors.push(`${label}: ${e.name}: mục tar loại "${e.type}" (${e.type === '1' || e.type === '2' ? 'liên kết' : 'lạ'}) — gói module chỉ chứa tệp thường`); continue; }
    if (!e.name.startsWith(ROOT)) { errors.push(`${label}: ${e.name}: nằm ngoài ${ROOT}`); continue; }
    const rel = e.name.slice(ROOT.length).replace(/\/$/, '');
    if (e.type === '5' && rel === '') continue;
    const bad = relPathError(rel);
    if (bad) { errors.push(`${label}: ${bad}`); continue; }
    if (e.type === '0') { if (seen.has(rel)) errors.push(`${label}: ${rel}: trùng tên trong gói`); seen.add(rel); }
  }
  if (errors.length) return { errors };
  const files = tarEntries(tar).map((e) => ({ rel: e.name.slice(ROOT.length), body: e.body }));
  const content = contentErrors(new Map(files.map((f) => [f.rel, f.body])));
  return { errors: content.errs.map((x) => `${label}: ${x}`), digest: codeDigest(files), manifest: content.manifest, files: files.length };
}

/**
 * `bizcity module verify <folder|file.tgz>`: thư mục do `pack` ghi ⇒ SHA256SUMS khớp từng tệp, integrity sha512 của .tgz khớp biên nhận,
 * băm mã của gói (giải nén trong bộ nhớ) khớp `artifact.sha256`, manifest trong gói khớp module của biên nhận; một .tgz trơn ⇒ chỉ kiểm cấu trúc.
 * Luôn từ chối: liên kết / mục tar lạ, đường dẫn thoát (.., tuyệt đối), node_modules, script cài, manifest mang `artifact`.
 */
export function verifyModule(target) {
  const abs = path.resolve(target);
  if (!existsSync(abs)) return { target: abs, errors: [`${abs}: không có`] };
  if (statSync(abs).isFile()) {
    const r = inspectTgz(readFileSync(abs), path.basename(abs));
    return { target: abs, receipt: false, ...r, module: r.manifest ? { id: r.manifest.id, key: r.manifest.key, version: r.manifest.version } : undefined, manifest: undefined };
  }
  const errors = [];
  const read = (f) => (existsSync(path.join(abs, f)) ? readFileSync(path.join(abs, f)) : null);
  const sumsBuf = read(SUMS);
  let sums = new Map();
  if (!sumsBuf) errors.push(`thiếu ${SUMS}`);
  else {
    try { sums = parseSums(sumsBuf.toString('utf8')); } catch (e) { errors.push(e.message); }
    for (const [f, h] of sums) {
      const bad = relPathError(f);
      if (bad || f.includes('/')) { errors.push(`${SUMS}: ${f}: tên tệp không hợp lệ`); continue; }
      const b = read(f);
      if (!b) errors.push(`${SUMS}: ${f} không có`);
      else if (sha256(b) !== h) errors.push(`${SUMS}: sha256 của ${f} không khớp tệp`);
    }
  }
  const rbuf = read(RECEIPT);
  let receipt = null;
  if (!rbuf) errors.push(`thiếu ${RECEIPT}`);
  else {
    try { receipt = JSON.parse(rbuf.toString('utf8')); } catch (e) { errors.push(`${RECEIPT} không đọc được: ${e.message}`); }
    if (sumsBuf && !sums.has(RECEIPT)) errors.push(`${SUMS}: thiếu ${RECEIPT}`);
  }
  if (receipt && receipt.schema !== MODULE_ARTIFACT_SCHEMA) errors.push(`${RECEIPT}: schema "${receipt.schema}" phải là ${MODULE_ARTIFACT_SCHEMA}`);
  const a = receipt?.artifact;
  if (receipt && (typeof a?.file !== 'string' || relPathError(a.file) || a.file.includes('/') || !a.file.endsWith('.tgz'))) errors.push(`${RECEIPT}: artifact.file không hợp lệ`);
  // biên nhận không dùng được ⇒ dừng; SHA256SUMS lệch thì vẫn kiểm tiếp để báo đủ (integrity, băm mã)
  if (!receipt || errors.some((e) => e.startsWith(RECEIPT) || e.startsWith(`thiếu ${RECEIPT}`))) return { target: abs, receipt: Boolean(receipt), errors };
  const tgz = read(a.file);
  if (!tgz) return { target: abs, receipt: true, errors: [`${a.file} không có`] };
  if (!sums.has(a.file)) errors.push(`${SUMS}: thiếu ${a.file}`);
  if (a.integrity !== sha512Integrity(tgz)) errors.push(`${a.file}: integrity sha512 không khớp ${RECEIPT}`);
  const sbom = read(receipt.sbom?.file ?? SBOM);
  if (!sbom) errors.push(`thiếu ${receipt.sbom?.file ?? SBOM}`);
  else if (receipt.sbom?.sha256 !== sha256(sbom)) errors.push(`${RECEIPT}: sha256 của SBOM không khớp tệp`);
  const r = inspectTgz(tgz, a.file);
  errors.push(...r.errors);
  if (!r.errors.length) {
    if (r.digest !== a.sha256) errors.push(`${a.file}: băm mã ${r.digest} khác artifact.sha256 ${a.sha256}`);
    const m = r.manifest;
    if (m && (m.key !== receipt.module?.key || m.version !== receipt.module?.version)) errors.push(`${a.file}: manifest ${m.key}@${m.version} khác module của ${RECEIPT} ${receipt.module?.key}@${receipt.module?.version}`);
  }
  return { target: abs, receipt: true, module: receipt.module, artifact: a, digest: r.digest, files: r.files, errors };
}
