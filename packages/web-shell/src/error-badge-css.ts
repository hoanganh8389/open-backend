// @bizcity-layer U web-shell
// [2026-12-31 08:47 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC A1 / A9 / A12 — kiểu huy hiệu lỗi kỹ thuật + khay nhỏ (mockup ban-soi.html #i6 · #i6s · #i6m). Màu chỉ token `var(--…)`.
//   Tệp riêng (không gộp vào inspector-css): khay nhỏ vẽ cả khi KHÔNG có thanh Bàn soi, không kéo kiểu của thanh theo.
const v = (name: string, fallback?: string) => (fallback ? `var(--${name}, ${fallback})` : `var(--${name})`);
const card = v('card'), border = v('border'), muted = v('muted'), fg = v('foreground'), mfg = v('muted-foreground');
const bad = v('destructive'), badSoft = v('destructive-soft'), warn = v('warning'), warnSoft = v('warning-soft');
const mono = v('font-mono', '"IBM Plex Mono", ui-monospace, monospace');
const sans = v('font-sans', 'Manrope, "Segoe UI", sans-serif');

/**
 * CSS of the error badge (on the Bàn soi bar and standalone), the "Mã tra cứu" section and the small tray (`.bz-mtc*`).
 * @bizcity-role UIX TRS
 */
export const MTC_CSS = `
.bz-mtc-badge{display:inline-flex;align-items:center;gap:4px;height:24px;padding:0 9px;border-radius:12px;border:0;background:${bad};color:${card};font:inherit;font-size:13px;font-weight:700;cursor:pointer;white-space:nowrap}
.bz-mtc-badge:focus-visible{outline:2px solid ${card};outline-offset:2px}
.bz-mtc-dock{position:relative;display:flex;align-items:center;padding:4px 16px;font-family:${sans};color:${fg}}
.bz-mtc-chip{box-shadow:0 1px 2px color-mix(in srgb,${fg} 18%,transparent)}
.bz-mtc-tray{position:absolute;left:16px;bottom:100%;margin-bottom:6px;width:min(380px,calc(100vw - 32px));background:${card};border:1px solid ${border};border-radius:12px;padding:10px 12px;display:grid;gap:8px;font-size:14px;box-shadow:0 12px 32px color-mix(in srgb,${fg} 16%,transparent);z-index:31}
.bz-mtc-head{display:flex;align-items:center;gap:6px}
.bz-mtc-sp{flex:1}
.bz-mtc-nav{background:none;border:0;font:inherit;color:${mfg};cursor:pointer;padding:2px 6px}
.bz-mtc-note{margin:0;font-size:13px;color:${mfg}}
.bz-mtc .bz-mono,.bz-mtc-tray .bz-mono{font-family:${mono}}
.bz-mtc-kind{display:inline-flex;height:20px;align-items:center;padding:0 8px;border-radius:10px;font-size:12px;font-weight:700;white-space:nowrap}
.bz-mtc-kind.bz-mtc-r{background:${badSoft};color:${bad}}
.bz-mtc-kind.bz-mtc-o{background:${warnSoft};color:${warn}}
.bz-mtc-act{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.bz-mtc-xs{display:inline-flex;align-items:center;height:28px;padding:0 10px;border-radius:7px;border:1px solid ${border};background:${card};color:${fg};font:inherit;font-size:13px;font-weight:600;cursor:pointer}
.bz-mtc-xs:disabled{opacity:.5;cursor:not-allowed}
.bz-mtc-chan{max-width:none;flex-basis:100%}
.bz-mtc-pre{margin:4px 0 0;padding:6px 8px;border-radius:6px;background:${muted};font-size:12px;white-space:pre-wrap;user-select:all}
@media (max-width:640px){
  .bz-mtc-tray{position:fixed;left:0;right:0;bottom:0;width:auto;margin:0;border-radius:18px 18px 0 0;padding:14px 16px 18px}
  .bz-ins-table td.bz-mtc-act{display:flex;padding-top:6px}
  .bz-ins-table td.bz-mtc-act::before{content:none}
}
`;
