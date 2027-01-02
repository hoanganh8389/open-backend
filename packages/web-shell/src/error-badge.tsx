// @bizcity-layer U web-shell
// [2026-12-31 08:47 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A1…A12 / B2…B5 — huy hiệu lỗi kỹ thuật (mockup ban-soi.html #i6 · #i6s · #i6m, chủ duyệt 2026-12-31)
/**
 * Huy hiệu "⚠ N lỗi kỹ thuật" + mục Mã tra cứu + khay nhỏ — thay khay nổi "Mã tra cứu" của app (open-ketoan MaTraCuu.tsx, đổi sau một bản phát hành).
 *
 * Dữ liệu: `khoMaTraCuu` (ma-tra-cuu-model.ts) — action-client ghi mọi phản hồi lỗi; chỉ mã (D019-6), không câu máy chủ.
 *   - Có thanh Bàn soi (người có `devtools:read`, Bàn soi bật): huy hiệu trên thanh; bấm ⇒ Bàn soi mở ở lượt lỗi kỹ thuật mới nhất, thẻ Lỗi (`openInspector(traceId, 'errors')`).
 *     Trong thẻ Lỗi có mục Mã tra cứu (5 lỗi gần nhất, cam lẫn đỏ, nhãn bằng chữ) với Chép · Báo lỗi · Mở lượt.
 *   - Không có thanh (không quyền, hoặc Bàn soi tắt ở bản chạy thật): huy hiệu đứng một mình ở chân trang, bấm ⇒ khay nhỏ chỉ có mã + Chép + Báo lỗi. Không đường vào trace.
 *   - "Từ chối đúng luật" (cam) không đếm; vẫn hiện ở màn như trước. Mở Bàn soi / khay ⇒ hết "chưa xem" (Q-I6-2: tính trong tab, không giữ qua tải lại).
 * Bàn điều tra (màn của open-ketoan, không ở lõi — LANES 953) không có ở đây; app thêm nút đó khi đổi sang huy hiệu (B7).
 */
import { useEffect, useState, type ReactElement } from 'react';
import { khoMaTraCuu, loaiLoi, noiDungBaoLoi, noiDungChep, tomTatMa, type LoiTraCuuLike } from './ma-tra-cuu-model.js';
import { styleEl } from './style-el.js';
import { MTC_CSS } from './error-badge-css.js';
// [2027-01-02 02:23 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC (R-STD-I18N-10) — mọi chữ của huy hiệu / mục / khay lấy từ bộ chuỗi shell (khoá mtc.*), vi là nguồn
import { useT, type ShellT } from './i18n.js';

// [2026-12-31 09:14 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 / A10 — nút thêm của app trên mỗi dòng mã tra cứu (vd Bàn điều tra của open-ketoan): lõi không biết đường dẫn của app, app đưa nhãn + việc làm.
/**
 * Extra action an app adds to each lookup-code row (e.g. open-ketoan "Bàn điều tra"), shown only to people with `devtools:read`. `when` hides it for some errors.
 * @bizcity-role CTR UIX
 */
export interface HanhDongMaTraCuu { label: string; onClick: (e: LoiTraCuuLike) => void; when?: (e: LoiTraCuuLike) => boolean }

// [2026-12-31 09:53 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 / A10 — nút thêm của app đăng ký bằng hàm (không thêm prop vào InspectorBar / OpenSilkFooter: api-surface băm cả kiểu props nội tuyến ⇒ thêm prop tuỳ chọn bị tính là phá vỡ)
// [2026-12-31 10:11 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 — đăng ký theo nhãn (gọi lại cùng nhãn ⇒ thay, không nhân đôi nút); trả hàm gỡ đúng các hành động của lần gọi đó
const hanhDong = new Map<string, HanhDongMaTraCuu>();
let hanhDongApp: readonly HanhDongMaTraCuu[] | undefined;
const ngheHanhDong = new Set<() => void>();
const baoHanhDong = (): void => { hanhDongApp = hanhDong.size ? [...hanhDong.values()] : undefined; for (const f of ngheHanhDong) f(); };
/**
 * Registers the app's extra lookup-code row actions (e.g. `datHanhDongMaTraCuu([{ label: 'Bàn điều tra', onClick: (e) => … }])`) for the Bàn soi bar and the
 * standalone tray of `OpenSilkFooter`. Shown only to people with `devtools:read`. Keyed by `label`: registering a label again replaces it (no duplicate
 * button). Returns a function that removes exactly the actions of this call (if not replaced since). `undefined` or `[]` removes every action.
 * @bizcity-role UIX
 */
export function datHanhDongMaTraCuu(actions: readonly HanhDongMaTraCuu[] | undefined): () => void {
  if (!actions?.length) { hanhDong.clear(); baoHanhDong(); return () => {}; }
  const mine = actions.map((a) => ({ ...a }));
  for (const a of mine) hanhDong.set(a.label, a);
  baoHanhDong();
  return () => { let doi = false; for (const a of mine) if (hanhDong.get(a.label) === a) { hanhDong.delete(a.label); doi = true; } if (doi) baoHanhDong(); };
}
function useHanhDongApp(): readonly HanhDongMaTraCuu[] | undefined {
  const [, setT] = useState(0);
  useEffect(() => { const f = () => setT((n) => n + 1); ngheHanhDong.add(f); return () => { ngheHanhDong.delete(f); }; }, []);
  return hanhDongApp;
}

// [2026-12-31 09:14 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A6 / A10 — lõi trả lời core.inspect.traces (bật hay tắt) ⇒ người xem có devtools:read; không quyền ⇒ lỗi. Khay riêng chỉ hiện nút thêm khi có quyền.
let coQuyen = false;
/**
 * Called by `InspectorBar` with whether the viewer holds `devtools:read` (core answered `core.inspect.traces`, on or off). Not for apps.
 * @bizcity-role UIX
 */
export function baoQuyenBanSoi(co: boolean): void { coQuyen = co; for (const f of [...ngheThanh]) f(); }

// Thanh Bàn soi đang vẽ (người có devtools:read, Bàn soi bật) ⇒ huy hiệu nằm trên thanh, khay riêng ở chân trang không vẽ.
let thanhVe = 0;
const ngheThanh = new Set<() => void>();
/**
 * Called by `InspectorBar` while it is drawn (`true`) and when it stops (`false`), so the standalone badge steps aside. Not for apps.
 * @bizcity-role UIX
 */
export function baoThanhBanSoi(ve: boolean): void {
  thanhVe = Math.max(0, thanhVe + (ve ? 1 : -1));
  for (const f of [...ngheThanh]) f();
}

/** Đọc kho và vẽ lại khi kho đổi. */
function useKho(): { ds: readonly LoiTraCuuLike[]; chuaXem: number } {
  const [, setN] = useState(0);
  useEffect(() => khoMaTraCuu.nghe(() => setN((n) => n + 1)), []);
  return { ds: khoMaTraCuu.ds(), chuaXem: khoMaTraCuu.chuaXem() };
}

/**
 * Error shown when the clipboard refuses (R-ERROR-UX: code · message · hint · help).
 * @bizcity-role CTR UIX
 */
export interface LoiChep { code: 'CLIPBOARD_BLOCKED'; message: string; hint: string; help: string }

const CHAN: LoiChep = {
  code: 'CLIPBOARD_BLOCKED',
  message: 'Trình duyệt không cho chép vào bộ nhớ tạm.',
  hint: 'Mở app qua https hoặc localhost, hoặc bôi đen mã bên dưới rồi nhấn Ctrl+C.',
  help: 'ma-tra-cuu.chep',
};

/**
 * Copy `text` to the clipboard; a missing or refusing clipboard (plain http on a LAN, blocked permission) gives `CLIPBOARD_BLOCKED`.
 * @bizcity-role UIX
 */
export async function chepMa(text: string, clip: { writeText(s: string): Promise<void> } | undefined = globalThis.navigator?.clipboard): Promise<{ ok: true } | { ok: false; error: LoiChep }> {
  if (!clip || typeof clip.writeText !== 'function') return { ok: false, error: CHAN };
  try { await clip.writeText(text); return { ok: true }; } catch { return { ok: false, error: CHAN }; }
}

/**
 * Text of a badge button: `chep` = Chép, `bao-loi` = Báo lỗi. Codes only (D019-6).
 * @bizcity-role UIX TRS
 */
export function noiDungNut(e: LoiTraCuuLike, nut: 'chep' | 'bao-loi'): string {
  return nut === 'chep' ? noiDungChep(e) : noiDungBaoLoi(e);
}

/**
 * What a click on the bar badge does: marks every error seen, then opens Bàn soi at the newest unseen technical error's trace on the Lỗi tab,
 * or — when that error has no trace id — opens the Lỗi tab without picking a trace.
 * @bizcity-role UIX
 */
export function moLoiMoiNhat(go: { openInspector: (traceId: string, tab: 'errors') => void; openErrorsTab: () => void }): void {
  const e = khoMaTraCuu.moiNhat();
  khoMaTraCuu.daXem();
  if (e?.traceId) go.openInspector(e.traceId, 'errors');
  else go.openErrorsTab();
}

const nhan = (e: LoiTraCuuLike, t: ShellT) => (loaiLoi(e) === 'ky-thuat' ? { cls: 'bz-mtc-r', text: t('mtc.kind_tech') } : { cls: 'bz-mtc-o', text: t('mtc.kind_rule') });
const gio = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };

/** Chép / Báo lỗi + ô lỗi khi không chép được. */
function NutThem({ e, them }: { e: LoiTraCuuLike; them?: readonly HanhDongMaTraCuu[] }): ReactElement | null {
  const ds = (them ?? []).filter((a) => !a.when || a.when(e));
  if (!ds.length) return null;
  return <>{ds.map((a) => <button key={a.label} type="button" className="bz-btn bz-mtc-xs" data-act="them" onClick={() => a.onClick(e)}>{a.label}</button>)}</>;
}

function NutChep({ e }: { e: LoiTraCuuLike }): ReactElement {
  const { t } = useT();
  const [kq, setKq] = useState<'' | 'chep' | 'bao-loi'>('');
  const [loi, setLoi] = useState<LoiChep | undefined>();
  const bam = (nut: 'chep' | 'bao-loi') => {
    void chepMa(noiDungNut(e, nut)).then((r) => { if (r.ok) { setLoi(undefined); setKq(nut); } else setLoi(r.error); });
  };
  return (
    <>
      <button type="button" className="bz-btn bz-mtc-xs" data-act="chep" onClick={() => bam('chep')}>{kq === 'chep' ? t('mtc.copied') : t('mtc.copy')}</button>
      <button type="button" className="bz-btn bz-mtc-xs" data-act="bao-loi" onClick={() => bam('bao-loi')} title={t('mtc.report_title')}>{kq === 'bao-loi' ? t('mtc.report_copied') : t('mtc.report')}</button>
      {loi ? (
        <div className="bz-ins-err bz-mtc-chan" role="alert">
          <b>{loi.message}</b><span>{t('mtc.fix', { hint: loi.hint })}</span><code className="bz-code">{t('mtc.code_help', { code: loi.code, help: loi.help })}</code>
          <pre className="bz-mono bz-mtc-pre">{noiDungChep(e)}</pre>
        </div>
      ) : null}
    </>
  );
}

/**
 * The "⚠ N lỗi kỹ thuật" button on the Bàn soi bar; nothing when there is no unseen technical error.
 * @bizcity-role UIX
 */
export function HuyHieuLoi({ onOpen }: { onOpen: () => void }): ReactElement | null {
  const { chuaXem } = useKho();
  const { t } = useT();
  if (!chuaXem) return null;
  return <button type="button" className="bz-ins-it bz-mtc-badge" data-mtc="huy-hieu" onClick={onOpen} aria-label={t('mtc.badge_label', { count: chuaXem })}>{t('mtc.badge', { count: chuaXem })}</button>;
}

const lyDoKhongMo = (e: LoiTraCuuLike, traceIds: readonly string[], t: ShellT): string | undefined => {
  if (!e.traceId) return t('mtc.no_trace');
  return traceIds.includes(e.traceId) ? undefined : t('mtc.trace_gone');
};

function DongMa({ e, traceIds, onOpenTrace, them }: { e: LoiTraCuuLike; traceIds: readonly string[]; onOpenTrace: (traceId: string) => void; them?: readonly HanhDongMaTraCuu[] }): ReactElement {
  const { t } = useT();
  const k = nhan(e, t), lyDo = lyDoKhongMo(e, traceIds, t);
  return (
    <tr data-loai={loaiLoi(e)}>
      <td data-l={t('mtc.col_kind')}><span className={`bz-mtc-kind ${k.cls}`}>{k.text}</span></td>
      <td data-l={t('mtc.col_code')} className="bz-mono">{e.code}{e.reason ? ` · ${e.reason}` : ''}</td>
      <td data-l={t('mtc.col_lookup')} className="bz-mono">{tomTatMa(e)}</td>
      <td data-l={t('mtc.col_api')} className="bz-mono">{e.api} · {e.screen}</td>
      <td data-l={t('mtc.col_at')}>{gio(e.at)}</td>
      <td className="bz-mtc-act">
        <NutChep e={e} />
        <NutThem e={e} them={them} />
        <button type="button" className="bz-btn bz-mtc-xs" data-act="mo-luot" disabled={Boolean(lyDo)} title={lyDo} onClick={() => e.traceId && onOpenTrace(e.traceId)}>{t('mtc.open_trace')}</button>
      </td>
    </tr>
  );
}

/**
 * "Mã tra cứu" section of the Bàn soi Lỗi tab: the last errors of this tab, with Chép · Báo lỗi · Mở lượt (disabled with the reason when the trace is not there).
 * @bizcity-role UIX TRS
 */
export function MucMaTraCuu({ traceIds, onOpenTrace, actions: actions0 }: { traceIds: readonly string[]; onOpenTrace: (traceId: string) => void; actions?: readonly HanhDongMaTraCuu[] }): ReactElement {
  const { ds } = useKho();
  const { t } = useT();
  const app = useHanhDongApp();
  const actions = actions0 ?? app;
  if (!ds.length) return <div className="bz-ins-box bz-mtc"><h4>{t('mtc.title')}</h4><p className="bz-ins-note">{t('mtc.empty')}</p></div>;
  return (
    <div className="bz-ins-box bz-mtc">
      <h4>{t('mtc.recent', { count: ds.length })}</h4>
      <table className="bz-ins-table">
        <thead><tr><th>{t('mtc.col_kind')}</th><th>{t('mtc.col_code')}</th><th>{t('mtc.col_lookup')}</th><th>{t('mtc.col_api')}</th><th>{t('mtc.col_at')}</th><th /></tr></thead>
        <tbody>{ds.map((e, i) => <DongMa key={`${e.at}-${i}`} e={e} traceIds={traceIds} onOpenTrace={onOpenTrace} them={actions} />)}</tbody>
      </table>
    </div>
  );
}

function Khay({ ds, i, setI, onClose, them }: { ds: readonly LoiTraCuuLike[]; i: number; setI: (f: (x: number) => number) => void; onClose: () => void; them?: readonly HanhDongMaTraCuu[] }): ReactElement {
  const e = ds[i]!;
  const { t } = useT();
  const k = nhan(e, t);
  return (
    <div className="bz-mtc-tray" role="dialog" aria-label={t('mtc.title')}>
      <div className="bz-mtc-head">
        <span className={`bz-mtc-kind ${k.cls}`}>{k.text}</span><span className="bz-mono">{e.code}</span>
        <span className="bz-mtc-sp" />
        <button type="button" className="bz-mtc-nav" onClick={() => setI((x) => Math.max(0, x - 1))} aria-label={t('mtc.newer')}>◀</button>
        <span>{i + 1}/{ds.length}</span>
        <button type="button" className="bz-mtc-nav" onClick={() => setI((x) => Math.min(ds.length - 1, x + 1))} aria-label={t('mtc.older')}>▶</button>
        <button type="button" className="bz-mtc-nav" onClick={onClose} aria-label={t('mtc.close')}>✕</button>
      </div>
      <div>{t('mtc.lookup_line')} <span className="bz-mono">{tomTatMa(e)}</span></div>
      <div className="bz-mtc-act"><NutChep e={e} /><NutThem e={e} them={them} /></div>
      <p className="bz-mtc-note">{them?.length ? t('mtc.note_off') : t('mtc.note_denied')}</p>
    </div>
  );
}

// [2026-12-31 09:58 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC PR B — hành động của khay riêng: prop, không thì đăng ký; chỉ khi người xem có quyền
function useHanhDongKhay(actions: readonly HanhDongMaTraCuu[] | undefined, canInspect: boolean | undefined): readonly HanhDongMaTraCuu[] | undefined {
  const app = useHanhDongApp();
  return (canInspect ?? coQuyen) ? actions ?? app : undefined;
}

/**
 * Standalone badge + small tray for people without the Bàn soi bar (no `devtools:read`, or Bàn soi off in production): codes, Chép, Báo lỗi, ◀ ▶ — never a trace.
 * Renders nothing while there is no unseen technical error and the tray is closed. `initialOpen` pre-renders the open tray (server render, snapshots, tests).
 * `actions` (default: those registered with `datHanhDongMaTraCuu`; app row actions such as "Bàn điều tra") show only to people with `devtools:read` (Bàn soi off in production); `canInspect` overrides that check (render tests).
 * @bizcity-role UIX TRS
 */
export function KhayMaTraCuu({ initialOpen = false, actions: actions0, canInspect }: { initialOpen?: boolean; actions?: readonly HanhDongMaTraCuu[]; canInspect?: boolean }): ReactElement | null {
  const { ds, chuaXem } = useKho();
  const { t } = useT();
  const them = useHanhDongKhay(actions0, canInspect);
  const [, setT] = useState(0);
  useEffect(() => { const f = () => setT((n) => n + 1); ngheThanh.add(f); return () => { ngheThanh.delete(f); }; }, []);
  const [open, setOpen] = useState(initialOpen);
  const [i, setI] = useState(0);
  useEffect(() => { if (open) khoMaTraCuu.daXem(); }, [open, ds]);
  if (thanhVe > 0 || (!(open && ds.length) && !chuaXem)) return null;
  return (
    <div className="bz-mtc-dock">
      {styleEl('ma-tra-cuu', MTC_CSS)}
      {open && ds.length ? <Khay ds={ds} i={Math.min(i, ds.length - 1)} setI={setI} onClose={() => setOpen(false)} them={them} /> : null}
      {chuaXem ? <button type="button" className="bz-mtc-badge bz-mtc-chip" data-mtc="huy-hieu-rieng" onClick={() => { setI(0); setOpen(true); }} aria-label={t('mtc.tray_badge_label', { count: chuaXem })}>{t('mtc.badge', { count: chuaXem })}</button> : null}
    </div>
  );
}
