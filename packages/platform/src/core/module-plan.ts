// @bizcity-layer P module-sdk
// Copyright (c) 2026 Johnny Chu (Chu Hoàng Anh) / BizCity. GPL-2.0-or-later. See LICENSE.
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-11-29 03:28 PM Johnny Chu - Chu Hoàng Anh] S005-ML-2 (PHASE-005 · 50 §4) — dời từ @bizcity/module-sdk/src/vong-doi.ts (S005-ML-1) xuống lõi để trình cài / bật
//   module của lõi (core/module-lifecycle.ts) dùng được; module-sdk xuất lại (một bản mã, chiều phụ thuộc module-sdk → platform giữ nguyên).
//   Không thêm phụ thuộc (R-PLAT-5): bộ so semver tối giản (^ ~ >= > <= < =, khoảng trắng = và, || = hoặc, * / x).

// ── semver tối giản ──────────────────────────────────────────────────────────────
// [2026-12-08 05:00 PM Johnny Chu - Chu Hoàng Anh] L-188 (chủ chọn a, 2026-12-08) — so PRERELEASE đúng semver (§11) và theo luật node-semver:
//   1.0.0-beta.2 < 1.0.0-beta.10 < 1.0.0; bản prerelease chỉ thoả một khoảng khi trong cùng nhóm điều kiện có một mốc prerelease CÙNG [chính, phụ, vá]
//   (vd 0.8.0-beta.7 thoả ">=0.8.0-beta.0 <0.9.0" nhưng KHÔNG thoả "^0.8.0"; 0.9.0-beta.1 không thoả "<0.9.0"). Trước đây phần "-beta.N" bị bỏ hẳn:
//   0.8.0-beta.6 thoả ">=0.8.0-beta.7". `includePrerelease` (so thứ tự thuần, bỏ luật cùng nhóm) cho phép so "bản mới hơn" của chính module.
type V = [number, number, number];
interface Ver { v: V; pre: readonly (string | number)[] }
const parseVer = (s: string): Ver | null => {
  const m = /^v?(\d+)(?:\.(\d+|x|\*))?(?:\.(\d+|x|\*))?(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z.-]+)?$/.exec(s.trim());
  if (!m) return null;
  const n = (x: string | undefined) => (x === undefined || x === 'x' || x === '*' ? 0 : Number(x));
  return { v: [n(m[1]), n(m[2]), n(m[3])], pre: m[4] ? m[4].split('.').map((p) => (/^\d+$/.test(p) ? Number(p) : p)) : [] };
};
const cmpV = (a: V, b: V) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
/** semver §11: không prerelease > có prerelease; số < chữ; số so số, chữ so theo ASCII; tiền tố ngắn hơn đứng trước. */
const cmpPre = (a: Ver['pre'], b: Ver['pre']): number => {
  if (!a.length || !b.length) return (a.length ? -1 : 0) + (b.length ? 1 : 0);
  for (let i = 0; i < Math.max(a.length, b.length); i += 1) {
    const x = a[i], y = b[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    if (x === y) continue;
    if (typeof x === 'number' && typeof y === 'number') return x - y;
    if (typeof x === 'number') return -1;
    if (typeof y === 'number') return 1;
    return x < y ? -1 : 1;
  }
  return 0;
};
const cmp = (a: Ver, b: Ver) => cmpV(a.v, b.v) || cmpPre(a.pre, b.pre);
const parts = (s: string) => (/^v?\d+(\.\d+|\.[x*])?(\.\d+|\.[x*])?/.exec(s.trim())?.[0].split('.').length ?? 0);
const at = (v: V): Ver => ({ v, pre: [] });

/** Một điều kiện → khoảng (min / max null = không chặn) + mốc đã viết (`ref`, cho luật prerelease) hoặc null nếu sai khuôn. */
interface Bound { min: Ver | null; incMin: boolean; max: Ver | null; incMax: boolean; ref: Ver | null }
function bound(c: string): Bound | null {
  const t = c.trim();
  if (t === '*' || t === 'x' || t === '') return { min: null, incMin: true, max: null, incMax: false, ref: null };
  const op = /^(\^|~|>=|<=|>|<|=)?\s*(.+)$/.exec(t);
  if (!op) return null;
  const r = parseVer(op[2]!); if (!r) return null;
  const v = r.v;
  const n = parts(op[2]!);
  const range = (max: V): Bound => ({ min: r, incMin: true, max: at(max), incMax: false, ref: r });
  switch (op[1]) {
    case '^': return range(v[0] > 0 ? [v[0] + 1, 0, 0] : v[1] > 0 || n < 3 ? [0, v[1] + 1, 0] : [0, 0, v[2] + 1]);
    case '~': return range(n >= 2 ? [v[0], v[1] + 1, 0] : [v[0] + 1, 0, 0]);
    case '>=': return { min: r, incMin: true, max: null, incMax: false, ref: r };
    case '>': return n >= 3 ? { min: r, incMin: false, max: null, incMax: false, ref: r } : { min: at(n === 2 ? [v[0], v[1] + 1, 0] : [v[0] + 1, 0, 0]), incMin: true, max: null, incMax: false, ref: r };
    case '<': return { min: null, incMin: true, max: r, incMax: false, ref: r };
    case '<=': return n >= 3 ? { min: null, incMin: true, max: r, incMax: true, ref: r } : { min: null, incMin: true, max: at(n === 2 ? [v[0], v[1] + 1, 0] : [v[0] + 1, 0, 0]), incMax: false, ref: r };
    default: return n >= 3 ? { min: r, incMin: true, max: r, incMax: true, ref: r } : range(n === 2 ? [v[0], v[1] + 1, 0] : [v[0] + 1, 0, 0]);
  }
}
const inBound = (x: Ver, b: Bound) => (b.min === null || (b.incMin ? cmp(x, b.min) >= 0 : cmp(x, b.min) > 0)) && (b.max === null || (b.incMax ? cmp(x, b.max) <= 0 : cmp(x, b.max) < 0));
/**
 * Khoảng semver hợp lệ (mọi điều kiện đọc được).
 * @bizcity-role FND
 */
export const validRange = (range: string): boolean => range.split('||').every((alt) => alt.trim().split(/\s+/).every((c) => bound(c) !== null));
/**
 * `version` thoả `range`? Sai khuôn ⇒ false. Bản prerelease chỉ thoả khi nhóm điều kiện có mốc prerelease cùng [chính, phụ, vá]
 * (luật node-semver), trừ khi `includePrerelease`.
 * @bizcity-role FND RNT
 */
export function satisfies(version: string, range: string, opts: { includePrerelease?: boolean } = {}): boolean {
  const x = parseVer(version); if (!x) return false;
  return range.split('||').some((alt) => {
    const bs = alt.trim().split(/\s+/).map(bound);
    if (bs.some((b) => b === null) || !bs.every((b) => inBound(x, b!))) return false;
    if (!x.pre.length || opts.includePrerelease) return true;
    return bs.some((b) => b!.ref !== null && b!.ref.pre.length > 0 && cmpV(b!.ref.v, x.v) === 0);
  });
}

// ── khai báo ─────────────────────────────────────────────────────────────────────
/**
 * Phụ thuộc của module: bản lõi + module khác theo khoá (không theo gói npm — PHASE-005 · 50 §4).
 * @bizcity-role CTR RNT
 */
export interface ModuleRequires { core?: string; modules?: Record<string, string> }

/**
 * Ngữ cảnh hook vòng đời — runtime cài / bật module truyền vào (S005-ML-2). Hook phải IDEMPOTENT (chạy lại không hỏng).
 * @bizcity-role CTR RNT
 */
export interface LifecycleCtx { moduleKey: string; [k: string]: unknown }
// [2026-12-27 01:04 PM Johnny Chu - Chu Hoàng Anh] L-255 — MỘT kiểu ModuleMigrations cho LifecycleModule, ModuleExtension và ServerModule: LANES 142 mở rộng hai chỗ, bỏ sót ServerModule ⇒ ModuleDef không còn gán được cho ServerModule (open-cake vỡ kiểu).
/**
 * Migration folders of a module: one folder, or several merged into one sequence by file name (R-CORE-3). One type for every place that takes a module.
 * @bizcity-role CTR
 */
export type ModuleMigrations = URL | string | readonly (URL | string)[];
/**
 * Optional module lifecycle hooks: `onInstall`, `onUpgrade`, `onEnable`/`onDisable` per tenant (disable keeps data), idempotent `onUninstall`, and `health` for readiness.
 * @bizcity-role CTR RNT
 */
export interface ModuleLifecycle {
  /** Một lần mỗi bản cài, sau migration của module. */
  onInstall?: (ctx: LifecycleCtx) => Promise<void> | void;
  /** Sau migration của bản mới. */
  onUpgrade?: (ctx: LifecycleCtx, v: { from: string; to: string }) => Promise<void> | void;
  /** Tạo dữ liệu mặc định cho tenant khi bật. */
  onEnable?: (ctx: LifecycleCtx, tenantId: string) => Promise<void> | void;
  /** Tắt cho tenant — KHÔNG xoá dữ liệu. */
  onDisable?: (ctx: LifecycleCtx, tenantId: string) => Promise<void> | void;
  // [2026-12-07 03:10 AM Johnny Chu - Chu Hoàng Anh] UAR-AT-15 Q-UAR-7 — gỡ mềm cả bản cài: chạy TRƯỚC khi ghi sổ; ném ⇒ sổ giữ nguyên, lần gỡ sau chạy lại (phải idempotent). KHÔNG xoá schema / dữ liệu.
  /** Gỡ module khỏi bản cài (gỡ mềm, giữ dữ liệu). Phải idempotent. */
  onUninstall?: (ctx: LifecycleCtx) => Promise<void> | void;
  /** Sức khoẻ — vào /ready và màn Tình trạng nền tảng. */
  health?: (ctx: LifecycleCtx) => Promise<{ ok: boolean; detail?: string }> | { ok: boolean; detail?: string };
}

/**
 * Đủ để lập kế hoạch: khoá, phiên bản, phụ thuộc. ModuleDef (defineModule) thoả kiểu này.
 * @bizcity-role CTR RNT
 */
// [2026-12-28 05:54 PM Johnny Chu - Chu Hoàng Anh] CER-A2 — phần manifest 1.x mà kế hoạch đọc (tuỳ chọn — module không khai thì như cũ)
/**
 * Manifest fields the install plan reads beyond key / version: required capabilities, ports, degradation, libraries, read views. All optional.
 * @bizcity-role CTR RNT
 */
export interface PlanManifestFields {
  requires?: { capabilities?: readonly string[] };
  ports?: { provides?: readonly { name: string; version: string }[]; requires?: readonly { name: string; version: string }[] };
  // [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] L-304 — như module-sdk (L-297): manifest đọc từ JSON cho kiểu string; chế độ lạ không phải suy giảm (degradationMode)
  degradation?: Readonly<Record<string, 'block' | 'hide' | 'readonly' | (string & {})>>;
  libraries?: readonly { id: string; required?: boolean; version?: string; contentHash?: string }[];
  data?: { reads?: readonly string[] };
}
export interface PlannableModule { manifest: { key: string; version: string } & PlanManifestFields; requires?: ModuleRequires }

// [2026-12-28 05:54 PM Johnny Chu - Chu Hoàng Anh] CER-A2 — cái host đang có, để kế hoạch kiểm thứ module cần (F3, F4). Mỗi chiều chỉ kiểm khi được truyền: không truyền ⇒ như trước (tương thích ngược).
/**
 * What the target host provides, for plan-time checks. Each dimension is checked only when given:
 * `capabilities` (capability ids the host declares) checks `requires.capabilities`; `ports` (registered port names, e.g. `listPorts()`) checks `ports.requires`
 * and also satisfies capabilities named by a port or under it (`ledger` ⇒ `ledger.submit`); `libraries` (id ⇒ version + contentHash) checks `libraries[]`.
 * Ports listed in another planned module's `ports.provides` count as provided.
 * @bizcity-role CTR RNT
 */
export interface PlanHost {
  capabilities?: Iterable<string>;
  ports?: Iterable<string>;
  libraries?: ReadonlyMap<string, { version: string; contentHash: string }>;
}
/**
 * A module the plan keeps but runs without something it declared optional in `degradation`: each reason names the missing capability / port and its mode.
 * @bizcity-role CTR RNT
 */
export interface DegradedModule { key: string; reasons: { need: string; mode: 'block' | 'hide' | 'readonly'; why: string }[] }

// [2026-12-30 08:28 PM Johnny Chu - Chu Hoàng Anh] L-304 — một chỗ đọc chế độ: chữ ngoài ba chế độ ⇒ coi như không khai, thiếu thì là LỖI (đóng), không phải suy giảm
/**
 * The declared degradation mode for a missing need, or `undefined` when none is declared or the value is not a known mode (the missing need is then an error).
 * @bizcity-role RNT GRD
 */
export function degradationMode(m: PlannableModule, need: string): 'block' | 'hide' | 'readonly' | undefined {
  const mode = m.manifest.degradation?.[need];
  return (['block', 'hide', 'readonly'] as const).find((x) => x === mode);
}

/** Tên đã được cấp (cổng / năng lực) có phủ `need` không: trùng tên, hoặc là tiền tố theo dấu chấm (`ledger` phủ `ledger.submit`). */
const covers = (have: ReadonlySet<string>, need: string): boolean => {
  if (have.has(need)) return true;
  for (let i = need.lastIndexOf('.'); i > 0; i = need.lastIndexOf('.', i - 1)) if (have.has(need.slice(0, i))) return true;
  return false;
};

// [2026-12-28 05:54 PM Johnny Chu - Chu Hoàng Anh] CER-A2 — kiểm thứ module cần mà host không có: lỗi, hoặc suy giảm khi `degradation` khai. Thuần (không đọc tệp / CSDL) — khung nhìn đọc kiểm ở installModules.
/**
 * Plan-time requirement check of one module against the host and the other planned modules. Returns errors (module cannot be installed) and
 * degradation reasons (installed, runs without the part). A required library that is absent or whose pin differs is always an error.
 * @bizcity-role RNT GRD
 */
export function requirementProblems(m: PlannableModule, host: PlanHost, others: readonly PlannableModule[] = []): { errors: string[]; degraded: DegradedModule['reasons'] } {
  const key = m.manifest.key; const errors: string[] = []; const degraded: DegradedModule['reasons'] = [];
  const provided = new Map<string, string>();
  for (const o of others) if (o !== m) for (const p of o.manifest.ports?.provides ?? []) provided.set(p.name, p.version);
  const hostPorts = host.ports ? new Set(host.ports) : undefined;
  const portNames = new Set<string>([...(hostPorts ?? []), ...provided.keys()]);
  // [2026-12-28 07:29 PM Johnny Chu - Chu Hoàng Anh] CER-L1 — một nhu cầu chỉ báo MỘT lần: Mua hàng khai cùng tên ở requires.capabilities và ports.requires ⇒ trước đây hai lý do / hai lỗi trùng
  const seenNeed = new Set<string>();
  const missing = (need: string, why: string): void => {
    if (seenNeed.has(need)) return;
    seenNeed.add(need);
    const mode = degradationMode(m, need);
    if (mode) degraded.push({ need, mode, why });
    else errors.push(`${key}: ${why} (CAPABILITY_MISSING)`);
  };
  if (host.capabilities) {
    const caps = new Set(host.capabilities);
    for (const c of m.manifest.requires?.capabilities ?? []) if (!caps.has(c) && !covers(portNames, c)) missing(c, `cần năng lực "${c}" nhưng host không có (không khai, không cổng nào cấp)`);
  }
  if (hostPorts) {
    for (const r of m.manifest.ports?.requires ?? []) {
      const v = provided.get(r.name);
      if (v !== undefined && !satisfies(v, r.version)) missing(r.name, `cần cổng "${r.name}" ${r.version}, module khác cấp bản ${v}`);
      else if (v === undefined && !hostPorts.has(r.name)) missing(r.name, `cần cổng "${r.name}" (${r.version}) nhưng host chưa gắn nhà cung cấp`);
    }
  }
  if (host.libraries) {
    for (const l of m.manifest.libraries ?? []) {
      const have = host.libraries.get(l.id);
      if (!have) { if (l.required) errors.push(`${key}: thư viện bắt buộc "${l.id}" không có trên host (LIBRARY_MISSING)`); continue; }
      if (l.version !== undefined && have.version !== l.version) errors.push(`${key}: thư viện "${l.id}" ghim ${l.version}, host có ${have.version} (LIBRARY_PIN_MISMATCH)`);
      else if (l.contentHash !== undefined && have.contentHash !== l.contentHash) errors.push(`${key}: thư viện "${l.id}" ghim contentHash ${l.contentHash.slice(0, 19)}…, host có ${have.contentHash.slice(0, 19)}… (LIBRARY_PIN_MISMATCH)`);
    }
  }
  return { errors, degraded };
}

// [2026-12-31 02:40 PM Johnny Chu - Chu Hoàng Anh] OB-L1 L-336 host-capabilities-derived — suy giảm khung nhìn đọc TỪNG khung nhìn (trước: một khoá data.read-views cho tất cả ⇒ host thiếu
//   bizcity_read.ledger_* từ chối nhan-su dù ledger.* đã khai suy giảm). Thứ tự: khoá của chính khung nhìn → năng lực cấp khung nhìn đó → data.read-views (như cũ).
//   Khung nhìn sổ cái do bên cấp cổng sổ đưa ra (đọc nó là một lần ledger.query); bảng này sẽ chuyển vào hợp đồng khung nhìn đọc của lõi khi hợp đồng được duyệt.
const READ_VIEW_CAPABILITY: Readonly<Record<string, string>> = { 'bizcity_read.ledger_entries': 'ledger.query', 'bizcity_read.ledger_lines': 'ledger.query' };
/**
 * Judge each read view a module declared but the target database lacks: degraded when the manifest's `degradation` names the view itself, the capability
 * that provides it (ledger views ⇒ `ledger.query`) or the blanket `data.read-views`; otherwise an error (READ_VIEW_MISSING).
 * @bizcity-role RNT GRD
 */
export function readViewProblems(m: PlannableModule, missingViews: readonly string[]): { errors: string[]; degraded: DegradedModule['reasons'] } {
  const errors: string[] = []; const degraded: DegradedModule['reasons'] = []; const blanket: string[] = [];
  for (const v of missingViews) {
    const cap = READ_VIEW_CAPABILITY[v];
    const mode = degradationMode(m, v) ?? (cap ? degradationMode(m, cap) : undefined);
    if (mode) degraded.push({ need: v, mode, why: `khung nhìn đọc không có trên CSDL đích: ${v}${degradationMode(m, v) ? '' : ` (suy giảm theo ${cap})`}` });
    else blanket.push(v);
  }
  if (blanket.length) {
    const mode = degradationMode(m, 'data.read-views');
    if (mode) degraded.push({ need: 'data.read-views', mode, why: `khung nhìn đọc không có trên CSDL đích: ${blanket.join(', ')}` });
    else errors.push(`khung nhìn đọc khai mà CSDL đích không có: ${blanket.join(', ')} — host phải cấp (migration của host / adapter) (READ_VIEW_MISSING)`);
  }
  return { errors, degraded };
}

/**
 * Thứ tự cài / nâng theo đồ thị phụ thuộc (phụ thuộc trước). Lỗi: module cần chưa có trong danh sách, phiên bản không thoả khoảng,
 * vòng phụ thuộc, khoá trùng; khi có `host`: năng lực / cổng / thư viện module cần mà host không có (`requirementProblems`). Có lỗi ⇒ `order` chỉ gồm các module
 * không dính lỗi (theo đúng thứ tự). `degraded`: module giữ lại nhưng chạy thiếu phần đã khai `degradation`.
 * @bizcity-role RNT
 */
export function planModules<T extends PlannableModule>(mods: readonly T[], host?: PlanHost): { order: T[]; errors: string[]; degraded: DegradedModule[] } {
  const errors: string[] = [];
  const by = new Map<string, T>();
  for (const m of mods) { if (by.has(m.manifest.key)) errors.push(`module "${m.manifest.key}" khai hai lần`); by.set(m.manifest.key, m); }
  const bad = new Set<string>();
  const degraded: DegradedModule[] = [];
  // [2026-12-28 05:54 PM Johnny Chu - Chu Hoàng Anh] CER-A2 — host truyền vào ⇒ module thiếu năng lực / cổng / thư viện bị loại như thiếu phụ thuộc (module cần nó cũng bị loại); thiếu thứ đã khai suy giảm ⇒ giữ, ghi lý do
  if (host) for (const m of by.values()) {
    const p = requirementProblems(m, host, [...by.values()]);
    if (p.errors.length) { errors.push(...p.errors); bad.add(m.manifest.key); }
    if (p.degraded.length) degraded.push({ key: m.manifest.key, reasons: p.degraded });
  }
  for (const m of by.values()) for (const [dep, range] of Object.entries(m.requires?.modules ?? {})) {
    const d = by.get(dep);
    if (!d) { errors.push(`${m.manifest.key} cần module "${dep}" (${range}) nhưng chưa có`); bad.add(m.manifest.key); }
    else if (!satisfies(d.manifest.version, range)) { errors.push(`${m.manifest.key} cần ${dep} ${range}, đang có ${d.manifest.version}`); bad.add(m.manifest.key); }
  }
  const order: T[] = []; const state = new Map<string, 'dang' | 'xong'>();
  const visit = (k: string, path: string[]): boolean => {
    if (state.get(k) === 'xong') return !bad.has(k);
    if (state.get(k) === 'dang') { const cyc = [...path.slice(path.indexOf(k)), k]; errors.push(`vòng phụ thuộc: ${cyc.join(' → ')}`); for (const c of cyc) bad.add(c); return false; }
    state.set(k, 'dang');
    let ok = !bad.has(k);
    for (const dep of Object.keys(by.get(k)?.requires?.modules ?? {})) if (by.has(dep) && !visit(dep, [...path, k])) ok = false;
    state.set(k, 'xong');
    if (!ok) bad.add(k); else order.push(by.get(k)!);
    return ok;
  };
  for (const k of [...by.keys()].sort()) visit(k, []);
  return { order, errors, degraded: degraded.filter((d) => !bad.has(d.key)) };
}

/**
 * Tắt module `key` có làm hỏng module đang bật nào không (đặc tả 50 §4: chặn, nêu tên). Trả danh sách module đang bật cần `key`.
 * @bizcity-role RNT GRD
 */
export const dependentsOf = (key: string, enabled: readonly PlannableModule[]): string[] =>
  enabled.filter((m) => m.manifest.key !== key && Object.keys(m.requires?.modules ?? {}).includes(key)).map((m) => m.manifest.key).sort();
