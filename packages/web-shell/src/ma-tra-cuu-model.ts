// @bizcity-layer U web-shell
// [2026-12-31 08:26 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B1 / B5 — kho mã tra cứu của lõi web (mockup i6 chủ duyệt 2026-12-31): huy hiệu "⚠ N lỗi kỹ thuật" trên thanh Bàn soi
//   đọc ở đây, không đọc trace của Bàn soi (lỗi có trước khi Bàn soi bật vẫn đếm). Thay kho `apps/web/src/lib/maTraCuu.ts` của open-ketoan sau một bản phát hành (B7).
/**
 * Mã tra cứu của lỗi API phía trình duyệt — bản gọn của `@bizcity/contracts` ma-tra-cuu.ts.
 *
 * web-shell không phụ thuộc `@bizcity/contracts` (gói đó cần zod lúc chạy; app không bundler phải thêm import map), nên tệp này viết lại các hàm cần cho huy hiệu.
 * Bảng mã (loại lỗi + câu mặc định) SINH từ danh mục lỗi: `ma-tra-cuu-map.ts`. Cổng `kiem:truoc-merge` chạy `tools/kiem-ma-tra-cuu.mjs`: bảng phải bằng bản sinh lại,
 * và mọi hàm dưới đây phải cho đúng kết quả như hàm cùng tên của contracts (mọi mã danh mục × nhiều status + 400 bản ghi). Sửa một bên mà không sửa bên kia ⇒ cổng đỏ.
 *
 * Luật riêng tư (D019-6): chỉ mã — mã lỗi, `details.reason`, requestId, traceId, đường dẫn đã bỏ query và thay đoạn không phải chữ thường bằng `:x`.
 * Không câu thông báo của máy chủ, không thân yêu cầu, không dữ liệu trên màn. Kho chỉ ở bộ nhớ của tab: đóng tab là hết, không localStorage.
 */
import { BUOC_LOI, MA_LOI } from './ma-tra-cuu-map.js';

/**
 * How to fix an error, as `details.remedy` carries it (static catalog text, no data).
 * @bizcity-role CTR TRS
 */
export interface CachSuaLike { steps: { text: string }[]; owner: string; verify: Record<string, unknown> }

/**
 * Lookup codes of one API error: code, HTTP status, request / trace id, reason, step, remedy, cleaned API path and screen, time.
 * Same shape as `LoiTraCuu` of `@bizcity/contracts`.
 * @bizcity-role CTR TRS
 */
export interface LoiTraCuuLike {
  code: string;
  status: number;
  requestId?: string;
  traceId?: string;
  reason?: string;
  step?: string;
  remedy?: CachSuaLike;
  api: string;
  screen: string;
  at: string;
}

/**
 * `tu-choi` = refused by the rules (the user can fix it), `ky-thuat` = technical failure (needs a developer).
 * @bizcity-role CTR TRS
 */
export type LoaiLoiLike = 'tu-choi' | 'ky-thuat';

const KHUON = {
  req: /^[A-Za-z0-9._:-]{1,128}$/,
  trace: /^[0-9a-f]{32}$/,
  ma: /^[A-Z][A-Z0-9_.]{1,63}$/,
  doan: /^[a-z][a-z0-9-]*$/,
} as const;

/**
 * Drop query / hash; every segment that is not plain lower-case becomes `:x`.
 * @bizcity-role TRS
 */
export function lamSachDuongDan(duong: string): string {
  const goc = duong.split(/[?#]/)[0] ?? '';
  const doan = goc.split('/').map((d) => (d && !KHUON.doan.test(d) ? ':x' : d));
  return doan.join('/') || '/';
}

const laChuoi = (v: unknown): v is string => typeof v === 'string';
const neuKhop = <K extends string>(khoa: K, v: unknown, re: RegExp): Partial<Record<K, string>> => (laChuoi(v) && re.test(v) ? ({ [khoa]: v } as Record<K, string>) : {});

function cachSua(v: unknown): CachSuaLike | undefined {
  const r = v as Partial<CachSuaLike> | null;
  if (!r || typeof r !== 'object' || typeof r.owner !== 'string' || !r.verify || typeof r.verify !== 'object') return undefined;
  const buoc = r.steps;
  if (!Array.isArray(buoc) || buoc.length === 0 || buoc.some((b) => !b || typeof b.text !== 'string')) return undefined;
  return r as CachSuaLike;
}

function maChinh(code: unknown, status: number): string {
  if (laChuoi(code) && KHUON.ma.test(code)) return code;
  return status === 0 || status >= 500 ? 'INTERNAL_ERROR' : `HTTP_${status}`;
}

type ChiTiet = { reason?: unknown; context?: { step?: unknown }; remedy?: unknown };
const chiTiet = (d: unknown): ChiTiet => (d && typeof d === 'object' && !Array.isArray(d) ? (d as ChiTiet) : {});

/**
 * Read the `error` part of an error response (and the X-Request-Id header when the body is broken) into lookup codes; malformed codes are dropped.
 * Same result as `docMaTuPhanHoi` of `@bizcity/contracts`.
 * @bizcity-role TRS
 */
export function docMaLoi(input: {
  status: number; method: string; path: string; screen: string;
  error?: { code?: unknown; requestId?: unknown; traceId?: unknown; details?: unknown } | null;
  headerRequestId?: string | null; now?: Date;
}): LoiTraCuuLike {
  const e = input.error ?? {};
  const d = chiTiet(e.details);
  const req = laChuoi(e.requestId) ? e.requestId : input.headerRequestId ?? undefined;
  const step = d.context?.step;
  const sua = cachSua(d.remedy);
  return {
    code: maChinh(e.code, input.status),
    status: input.status,
    ...neuKhop('requestId', req, KHUON.req),
    ...neuKhop('traceId', laChuoi(e.traceId) ? e.traceId.toLowerCase() : undefined, KHUON.trace),
    ...neuKhop('reason', d.reason, KHUON.ma),
    ...(laChuoi(step) && BUOC_LOI.includes(step) ? { step } : {}),
    ...(sua ? { remedy: sua } : {}),
    api: `${input.method.toUpperCase()} ${lamSachDuongDan(input.path)}`,
    screen: lamSachDuongDan(input.screen),
    at: (input.now ?? new Date()).toISOString(),
  };
}

/**
 * Classify an error from the core catalog (category server / platform ⇒ technical), else from the HTTP status (4xx ⇒ refused).
 * @bizcity-role TRS
 */
export function loaiLoi(e: Pick<LoiTraCuuLike, 'code' | 'status'>): LoaiLoiLike {
  const m = Object.prototype.hasOwnProperty.call(MA_LOI, e.code) ? MA_LOI[e.code] : undefined;
  if (m) return m.kt ? 'ky-thuat' : 'tu-choi';
  return e.status >= 400 && e.status < 500 ? 'tu-choi' : 'ky-thuat';
}

const cauCuaMa = (code: string): string => (Object.prototype.hasOwnProperty.call(MA_LOI, code) ? MA_LOI[code]!.cau : 'Lỗi không có trong danh mục');

/**
 * "req-1a2b… · 0af76519…" — short form of the request / trace id for the badge tray.
 * @bizcity-role TRS
 */
export function tomTatMa(e: LoiTraCuuLike): string {
  const ngan = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n)}…`);
  const phan: string[] = [];
  if (e.requestId) phan.push(ngan(e.requestId, 16));
  if (e.traceId) phan.push(ngan(e.traceId, 8));
  return phan.length ? phan.join(' · ') : '(không có mã)';
}

const maVaLyDo = (e: LoiTraCuuLike, noi: string) => (e.reason ? `${e.code}${noi}${e.reason}` : e.code);

/**
 * Text of the **Chép** (copy) button: enough for a developer to look it up, no data.
 * @bizcity-role TRS
 */
export function noiDungChep(e: LoiTraCuuLike): string {
  const dong = [`Mã lỗi: ${e.reason ? `${e.code} (${e.reason})` : e.code} — HTTP ${e.status}`, `requestId: ${e.requestId ?? '—'}`, `traceId: ${e.traceId ?? '—'}`];
  if (e.step) dong.push(`Bước: ${e.step}`);
  dong.push(`Lúc: ${e.at}`, `Màn: ${e.screen}`, `API: ${e.api}`);
  return dong.join('\n');
}

/**
 * Versions shown in a bug report: app, kernel, standard.
 * @bizcity-role CTR TRS
 */
export interface PhienBanLike { version?: string; kernel?: string; standard?: string }

/**
 * Text of the **Báo lỗi** (report) button, following `.github/ISSUE_TEMPLATE/bao-loi.yml`; the reporter fills in the reproduction.
 * @bizcity-role TRS
 */
export function noiDungBaoLoi(e: LoiTraCuuLike, pb?: PhienBanLike): string {
  const ban = pb ? [pb.version, pb.kernel, pb.standard].map((x) => x || '?').join(' / ') : '(xem GET /api/v1/system/health)';
  const muc = loaiLoi(e) === 'ky-thuat' ? 'sev2? (lỗi kỹ thuật — chọn lại khi mở issue)' : 'sev3? (từ chối đúng luật — chọn lại khi mở issue)';
  const dau = [`**Mức độ:** ${muc}`, `**Phiên bản (version / kernel / standard):** ${ban}`, `**requestId:** ${e.requestId ?? '—'}`, `**traceId:** ${e.traceId ?? '—'}`,
    `**Mã lỗi:** ${maVaLyDo(e, ' / ')} (HTTP ${e.status}) — ${cauCuaMa(e.code)}`];
  if (e.step) dau.push(`**Bước:** ${e.step}`);
  const cuoi = ['**Các bước tái hiện:**', '1. Mở màn …', '2. Nhập … (dữ liệu mẫu / hư cấu, KHÔNG dán dữ liệu thật)', '3. Bấm …', '', '**Mong đợi và thực tế:**', '…'];
  return [...dau, `**Lúc:** ${e.at}`, `**Màn / API:** ${e.screen} → ${e.api}`, '', ...cuoi].join('\n');
}

const GIU = 5;
let ganDay: LoiTraCuuLike[] = [];
const thuTu = new WeakMap<LoiTraCuuLike, number>();
let dem = 0, daXemDen = 0;
const ngheTa = new Set<() => void>();
const bao = () => { for (const f of [...ngheTa]) f(); };
const chuaXemDs = () => ganDay.filter((e) => (thuTu.get(e) ?? 0) > daXemDen && loaiLoi(e) === 'ky-thuat');

/**
 * Recent API errors of this tab (newest first, at most 5) and the count of technical errors among them recorded since the last open. In memory only.
 * `ghi` records, `daXem` marks everything seen (opening Bàn soi or the tray), `nghe` subscribes and returns the unsubscribe function.
 * @bizcity-role UIX TRS
 */
export const khoMaTraCuu = {
  ghi(e: LoiTraCuuLike): void { dem += 1; thuTu.set(e, dem); ganDay = [e, ...ganDay].slice(0, GIU); bao(); },
  ds: (): readonly LoiTraCuuLike[] => ganDay,
  chuaXem: (): number => chuaXemDs().length,
  /** Newest technical error not yet seen (the badge opens Bàn soi at its trace). */
  moiNhat: (): LoiTraCuuLike | undefined => chuaXemDs()[0],
  daXem(): void { const co = chuaXemDs().length > 0; daXemDen = dem; if (co) bao(); },
  xoa(): void { ganDay = []; daXemDen = dem; bao(); },
  nghe(f: () => void): () => void { ngheTa.add(f); return () => { ngheTa.delete(f); }; },
};
