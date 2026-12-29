// @bizcity-layer P module-sdk
// [2026-12-11 11:39 PM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-11-29 02:28 PM Johnny Chu - Chu Hoàng Anh] S005-ML-1 — rút nguyên văn từ open-ketoan packages/module-sdk/src/manifest.ts @ 0237a4d (R-CORE-10, đường A).
// [2026-11-02 12:45 AM Johnny Chu - Chu Hoàng Anh] PHASE-011 — kiểu manifest tối thiểu cho defineModule (bizcity_module@1; schema đầy đủ ở docs/contracts/BIZCITY-MODULE-v1.schema.json)
import { secretDeclErrors, type SecretDecl } from '@bizcity/platform/core/secrets';
import { validRange } from '@bizcity/platform/core/module-plan';
import { PORT_NAME_RE } from '@bizcity/platform/core/ports';
/**
 * Phần manifest `bizcity.module.json` mà SDK đọc. Các trường khác giữ nguyên (bộ kiểm SC-CON-2 kiểm theo schema đầy đủ).
 * @bizcity-role CTR
 */
export interface ModuleManifestLike {
  contract: string;
  id: string;
  key: string;
  kind: string;
  version: string;
  label: string;
  // [2026-12-28 05:33 PM Johnny Chu - Chu Hoàng Anh] CER-A1 — requires.core / requires.modules đọc được từ manifest (1.x additive); mã vẫn khai được qua defineModule({ requires })
  requires: { capabilities: string[]; core?: string; modules?: Record<string, string> };
  /** 1.x — the packed artifact this manifest describes (never inside the package itself). */
  artifact?: ModuleArtifact;
  /** 1.x — source paths this module owns (relative POSIX paths / globs inside the repo). */
  owns?: { paths?: string[] };
  /** 1.x — ports the module provides / requires, with version (exact for provides, range for requires). */
  ports?: ModulePorts;
  /** 1.x — a requirement (capability or port) the module can run without, and how the missing part behaves. */
  // [2026-12-29 11:03 AM Johnny Chu - Chu Hoàng Anh] L-271 — import JSON cho kiểu string, không phải chữ cố định: kiểu nhận string, `degradation` được manifestFieldErrors kiểm lúc nạp
  degradation?: Record<string, DegradationMode | (string & {})>;
  /** Shared libraries the module uses (1.5); 1.x adds an optional pin: `version` + `contentHash`. */
  libraries?: ModuleLibraryDecl[];
  actions?: string[];
  waivers?: { rule: string; reason?: string; adr?: string; expires?: string }[];
  // [2026-11-25 08:55 PM Võ Hoàng] FLOW — platform.secrets: bí mật module khai (BIZCITY-SECRETS-v1 §3) (đóng góp)
  /** Bí mật module dùng qua ctx.secrets: `{ name: '<key>.<tên>', scope: 'tenant' | 'book' | 'branch', label }`. Tên không khai bị chặn. */
  secrets?: SecretDecl[];
  [field: string]: unknown;
}

// [2026-11-17 05:30 PM khanhtd] NT-HT-003 — GĐ4 (§14, H13): màn × thao tác của module khai ở manifest extensions.screens[] — Core tự đăng ký (HT12, GET /api/v1/man-hinh)
/**
 * Loại thao tác: xem / ghi (thêm, sửa, duyệt…) / huy (xoá, huỷ) / xuat (xuất Excel).
 * @bizcity-role CTR GRD
 */
export type ModuleScreenKind = 'xem' | 'ghi' | 'huy' | 'xuat';
/**
 * One button on a module screen, guarded by one permission: its label and kind (view, write, cancel or export).
 * @bizcity-role CTR GRD
 */
export interface ModuleScreenOperation { permission: string; label: string; kind: ModuleScreenKind }
/**
 * Một màn của module: `key` = `<module>.<màn>`, mỗi nút (Xem, Thêm, Sửa, Xoá, Duyệt, Xuất, nút riêng) là một thao tác gác bằng một quyền
 * khai ở `permissions[]`. Bắt buộc có thao tác `xem`. Quyền của màn module KHÔNG được quyền Core kéo theo (mặc định cấm, ADR-0027).
 * @bizcity-role CTR GRD
 */
export interface ModuleScreen { key: string; code?: string; group?: string; label: string; path?: string; operations: Record<string, ModuleScreenOperation> }

const SCREEN_KINDS: readonly string[] = ['xem', 'ghi', 'huy', 'xuat'];

/**
 * Màn module khai trong manifest (rỗng khi không khai).
 * @bizcity-role CTR
 */
export const moduleScreens = (m: ModuleManifestLike): ModuleScreen[] =>
  ((m.extensions as { screens?: ModuleScreen[] } | undefined)?.screens ?? []);

/**
 * Lỗi khai màn của module (rỗng = đúng). defineModule dừng nạp khi có lỗi; bộ kiểm module dùng lại.
 * @bizcity-role GRD
 */
export function screenErrors(m: ModuleManifestLike): string[] {
  const bad: string[] = [];
  const declared = new Set(((m.permissions as { key: string }[] | undefined) ?? []).map((p) => p.key));
  const keyRe = new RegExp(`^${m.key.replace(/[-]/g, '\-')}\.[a-z0-9][a-z0-9.-]*$`);
  const seen = new Set<string>();
  for (const s of moduleScreens(m)) {
    const at = `màn ${s.key}`;
    if (!keyRe.test(s.key)) bad.push(`${at}: khoá phải dạng "${m.key}.<màn>"`);
    if (seen.has(s.key)) bad.push(`${at}: khoá trùng`);
    seen.add(s.key);
    if (!s.label?.trim()) bad.push(`${at}: thiếu label`);
    if (s.path !== undefined && s.path !== `/app/${m.key}` && !s.path.startsWith(`/app/${m.key}/`)) bad.push(`${at}: path "${s.path}" phải nằm dưới /app/${m.key}/`);
    if (!s.operations?.xem) bad.push(`${at}: thiếu thao tác "xem"`);
    for (const [k, o] of Object.entries(s.operations ?? {})) {
      if (!SCREEN_KINDS.includes(o.kind)) bad.push(`${at}.${k}: kind "${o.kind}" (cần ${SCREEN_KINDS.join(' / ')})`);
      if (!o.permission?.startsWith(`${m.key}:`)) bad.push(`${at}.${k}: quyền "${o.permission}" phải dạng "${m.key}:<việc>"`);
      else if (!declared.has(o.permission)) bad.push(`${at}.${k}: quyền "${o.permission}" chưa khai ở permissions[]`);
      if (!o.label?.trim()) bad.push(`${at}.${k}: thiếu label`);
    }
  }
  return bad;
}

// [2026-11-25 08:55 PM Võ Hoàng] FLOW — platform.secrets: kiểm khai secrets[] (tên <key>.<tên>, phạm vi tenant / book / branch, nhãn, không trùng) (đóng góp)
/**
 * Bí mật module khai trong manifest (rỗng khi không khai).
 * @bizcity-role CTR
 */
export const moduleSecrets = (m: ModuleManifestLike): SecretDecl[] => (Array.isArray(m.secrets) ? m.secrets : []);
/**
 * Lỗi khai bí mật của module (rỗng = đúng). defineModule dừng nạp khi có lỗi.
 * @bizcity-role GRD
 */
export const secretsErrors = (m: ModuleManifestLike): string[] =>
  m.secrets !== undefined && !Array.isArray(m.secrets) ? ['secrets phải là mảng'] : secretDeclErrors(m.key, moduleSecrets(m));

// [2026-12-28 05:33 PM Johnny Chu - Chu Hoàng Anh] CER-A1 (PHASE-009 doc 62 §7, doc 63 §6 A1) — trường 1.x additive của bizcity_module@1: một nguồn kiểu + một hàm kiểm
//   (manifestFieldErrors) dùng chung cho inspectModuleDir (khám thư mục, không chạy mã) và defineModule (nạp mã). Mọi trường đều tuỳ chọn: manifest cũ hợp lệ y như trước.
/**
 * How a missing optional requirement behaves: `block` (calls into it deny with the structured error), `hide` (its screens are hidden), `readonly` (reads work, writes deny).
 * @bizcity-role CTR
 */
export type DegradationMode = 'block' | 'hide' | 'readonly';
/**
 * Allowed degradation modes, in one place.
 * @bizcity-role CTR
 */
export const DEGRADATION_MODES: readonly DegradationMode[] = ['block', 'hide', 'readonly'];
/**
 * The packed artifact a manifest describes: tgz file name, `sha256` = code digest of the unpacked module folder (`hashModuleDir`, the same value
 * `module_registry.build_hash` records), `integrity` = sha512 of the tgz bytes (npm SRI form), `sourceCommit` = full git commit it was packed from.
 * @bizcity-role CTR TRS
 */
export interface ModuleArtifact { file: string; sha256: string; integrity?: string; sourceCommit?: string }
/**
 * One port reference: a port name (`definePort` pattern) and a version — exact semver for `provides`, a semver range for `requires`.
 * @bizcity-role CTR INT
 */
export interface ModulePortRef { name: string; version: string }
/**
 * Ports a module provides to others and ports it requires from the host or other modules.
 * @bizcity-role CTR INT
 */
export interface ModulePorts { provides?: ModulePortRef[]; requires?: ModulePortRef[] }
/**
 * A shared library declaration (`libraries[]`): id, fields, date basis, required flag and, from 1.x, an optional pin (`version`, `contentHash`).
 * `at` accepts any string because a JSON import is typed that way; only `docDate` and `today` have a meaning.
 * @bizcity-role CTR GRD
 */
export interface ModuleLibraryDecl { id: string; fields?: string[]; at?: 'docDate' | 'today' | (string & {}); required?: boolean; version?: string; contentHash?: string }

const SEMVER_X = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?(\+[0-9A-Za-z.-]+)?$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const INTEGRITY_RE = /^sha512-[A-Za-z0-9+/]{86}==$/;
const COMMIT_RE = /^[0-9a-f]{40}$/;
const ARTIFACT_FILE_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.tgz$/;
const CAPABILITY_RE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;
const LIBRARY_ID_RE = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/;
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/**
 * Whether an owned path stays inside the repo: relative, POSIX separators, no `..`, no drive letter, no empty segment. Globs (`*`, `**`) are allowed.
 * @bizcity-role GRD
 */
export function ownedPathError(p: unknown): string | null {
  if (typeof p !== 'string' || !p.trim()) return 'phải là chuỗi khác rỗng';
  if (p.includes('\\')) return 'dùng "/" (không "\\")';
  if (p.startsWith('/') || /^[A-Za-z]:/.test(p)) return 'phải là đường dẫn tương đối trong repo';
  const segs = p.replace(/\/$/, '').split('/');
  if (segs.some((s) => s === '..')) return 'không được ra ngoài repo ("..")';
  if (segs.some((s) => s === '' || s === '.')) return 'có đoạn rỗng hoặc "."';
  return null;
}

/**
 * Errors in the 1.x additive manifest fields (`artifact`, `owns.paths`, `ports`, `degradation`, `requires.core`, `libraries[].version / contentHash`);
 * empty when they are absent or correct. One function for `inspectModuleDir` and `defineModule`.
 * @bizcity-role GRD CTR
 */
export function manifestFieldErrors(m: Record<string, unknown>): string[] {
  const bad: string[] = [];
  const req = isObj(m.requires) ? m.requires : {};
  if (req.core !== undefined && (typeof req.core !== 'string' || !validRange(req.core))) bad.push(`requires.core "${String(req.core)}" không phải khoảng semver`);
  if (m.artifact !== undefined) {
    const a = m.artifact;
    if (!isObj(a)) bad.push('artifact phải là { file, sha256, integrity?, sourceCommit? }');
    else {
      if (typeof a.file !== 'string' || !ARTIFACT_FILE_RE.test(a.file)) bad.push(`artifact.file "${String(a.file)}" phải là tên tệp .tgz (không thư mục)`);
      if (typeof a.sha256 !== 'string' || !DIGEST_RE.test(a.sha256)) bad.push(`artifact.sha256 "${String(a.sha256)}" phải dạng sha256:<64 hex> (băm thư mục mã, hashModuleDir)`);
      if (a.integrity !== undefined && (typeof a.integrity !== 'string' || !INTEGRITY_RE.test(a.integrity))) bad.push(`artifact.integrity "${String(a.integrity)}" phải dạng sha512-<base64> (băm tệp tgz)`);
      if (a.sourceCommit !== undefined && (typeof a.sourceCommit !== 'string' || !COMMIT_RE.test(a.sourceCommit))) bad.push(`artifact.sourceCommit "${String(a.sourceCommit)}" phải là commit git đủ 40 hex`);
      for (const k of Object.keys(a)) if (!['file', 'sha256', 'integrity', 'sourceCommit'].includes(k)) bad.push(`artifact.${k}: trường lạ`);
    }
  }
  if (m.owns !== undefined) {
    if (!isObj(m.owns) || (m.owns.paths !== undefined && !Array.isArray(m.owns.paths))) bad.push('owns phải là { paths: ["<đường dẫn tương đối>"] }');
    else {
      const seen = new Set<string>();
      for (const p of (m.owns.paths as unknown[] | undefined) ?? []) {
        const e = ownedPathError(p);
        if (e) bad.push(`owns.paths "${String(p)}": ${e}`);
        else if (seen.has(p as string)) bad.push(`owns.paths "${String(p)}" khai hai lần`);
        seen.add(p as string);
      }
    }
  }
  const portNames = { provides: new Set<string>(), requires: new Set<string>() };
  if (m.ports !== undefined) {
    if (!isObj(m.ports)) bad.push('ports phải là { provides?: [...], requires?: [...] }');
    else for (const side of ['provides', 'requires'] as const) {
      const list = m.ports[side];
      if (list === undefined) continue;
      if (!Array.isArray(list)) { bad.push(`ports.${side} phải là mảng { name, version }`); continue; }
      for (const r of list) {
        if (!isObj(r) || typeof r.name !== 'string' || !PORT_NAME_RE.test(r.name)) { bad.push(`ports.${side}: tên cổng "${isObj(r) ? String(r.name) : String(r)}" sai khuôn definePort`); continue; }
        if (portNames[side].has(r.name)) bad.push(`ports.${side}: cổng "${r.name}" khai hai lần`);
        portNames[side].add(r.name);
        const v = r.version;
        if (side === 'provides' && (typeof v !== 'string' || !SEMVER_X.test(v))) bad.push(`ports.provides.${r.name}: version "${String(v)}" phải là semver x.y.z`);
        if (side === 'requires' && (typeof v !== 'string' || !validRange(v))) bad.push(`ports.requires.${r.name}: version "${String(v)}" phải là khoảng semver`);
      }
    }
    for (const n of portNames.requires) if (portNames.provides.has(n)) bad.push(`ports: cổng "${n}" vừa cấp vừa cần`);
  }
  if (m.degradation !== undefined) {
    if (!isObj(m.degradation)) bad.push('degradation phải là { "<năng lực hoặc cổng>": "block" | "hide" | "readonly" }');
    else {
      const caps = new Set(Array.isArray(req.capabilities) ? req.capabilities.filter((c): c is string => typeof c === 'string') : []);
      for (const [k, mode] of Object.entries(m.degradation)) {
        if (!(DEGRADATION_MODES as readonly unknown[]).includes(mode)) bad.push(`degradation.${k}: chế độ "${String(mode)}" không có (cần ${DEGRADATION_MODES.join(' / ')})`);
        if (!CAPABILITY_RE.test(k)) bad.push(`degradation: khoá "${k}" sai khuôn`);
        else if (!caps.has(k) && !portNames.requires.has(k)) bad.push(`degradation.${k}: không có trong requires.capabilities hay ports.requires — chỉ thứ module cần mới suy giảm được`);
      }
    }
  }
  if (Array.isArray(m.libraries)) {
    for (const l of m.libraries) {
      if (!isObj(l) || typeof l.id !== 'string' || !LIBRARY_ID_RE.test(l.id)) { bad.push(`libraries: id "${isObj(l) ? String(l.id) : String(l)}" sai khuôn`); continue; }
      if (l.version !== undefined && (typeof l.version !== 'string' || !SEMVER_X.test(l.version))) bad.push(`libraries.${l.id}: version "${String(l.version)}" phải là semver x.y.z`);
      if (l.contentHash !== undefined && (typeof l.contentHash !== 'string' || !DIGEST_RE.test(l.contentHash))) bad.push(`libraries.${l.id}: contentHash "${String(l.contentHash)}" phải dạng sha256:<64 hex>`);
    }
  } else if (m.libraries !== undefined) bad.push('libraries phải là mảng');
  return bad;
}
