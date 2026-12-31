// @bizcity-layer U web-shell
// [2026-12-12 01:38 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role + nhãn lớp U web-shell; chỉ chú thích, không đổi hành vi (K0)
// [2026-11-29 08:56 PM Johnny Chu - Chu Hoàng Anh] FOOTER-1 — chủ chốt: chân trang chỉ ghi "Open Silk phiên bản x", dưới cùng bên phải, chữ nhỏ
/**
 * Chân trang chung cho mọi app dùng Open Silk. App gắn ở cuối khung:
 *
 *   import { OpenSilkFooter } from '@bizcity/web-shell/footer';
 *   <OpenSilkFooter call={call} />
 *
 * Số phiên bản đọc từ action `core.meta.about` của lõi (app mount như `core.meta.menu`) — không app nào tự ghép chuỗi.
 * Chưa tải xong hoặc lỗi ⇒ giữ chỗ trống, không báo lỗi ở chân trang (chân trang không phải nơi làm người dùng lo).
 * className tiền tố `bz-` như các thành phần khác; kiểu mặc định nằm inline để app chưa có CSS vẫn đúng: nhỏ, góc dưới phải.
 *
 * Bàn soi gắn SẴN ngay trên chân trang (chủ chốt 2026-12-08: Bàn soi là tính năng mặc định của mọi app viết trên Open Silk).
 * Máy chủ tắt Bàn soi, chưa gắn `core.inspect.*`, hoặc người dùng không có `devtools:read` ⇒ thanh không vẽ gì.
 * App muốn tự đặt thanh chỗ khác: `<OpenSilkFooter call={call} inspector={false} />`.
 *
 * Huy hiệu "⚠ N lỗi kỹ thuật" (S006-I6-MTC): có thanh Bàn soi ⇒ nằm trên thanh; không có thanh (không quyền `devtools:read`, Bàn soi tắt) ⇒ đứng một mình ở chân trang,
 * bấm mở khay nhỏ chỉ có mã + Chép + Báo lỗi. Dữ liệu từ lỗi API mà action-client đã ghi (chỉ mã).
 * `errorActions`: nút thêm của app trên mỗi dòng mã tra cứu (vd Bàn điều tra), chỉ hiện cho người có `devtools:read`.
 *
 * Thanh Bàn soi và dòng phiên bản nằm TRONG một `<footer>` (L-256): app dựng khung bằng lưới chỉ cần cho
 * `footer` trải hết chiều ngang (`.app > footer { grid-column: 1 / -1 }`), không phải biết tới `.bz-ins`.
 */
import { useEffect, useState, type ReactElement } from 'react';
import type { Call } from './components.js';
// [2026-12-08 11:48 PM Johnny Chu - Chu Hoàng Anh] S006-I5-4 — chân trang chung mang sẵn thanh Bàn soi
import { InspectorBar, type InspectorInitial } from './inspector-bar.js';
// [2026-12-31 08:48 PM Johnny Chu - Chu Hoàng Anh] S006-I6-MTC B4 — huy hiệu lỗi kỹ thuật đứng một mình + khay nhỏ khi không có thanh Bàn soi (không quyền / Bàn soi tắt)
import { KhayMaTraCuu, type HanhDongMaTraCuu } from './error-badge.js';
// [2026-12-03 12:04 AM Johnny Chu - Chu Hoàng Anh] KHUNG-I18N-2 — chữ chân trang qua khoá `footer.version` (hàm thuần nhận `t`, thành phần dùng useT)
import { shellT, type ShellT } from './i18n-core.js';
import { useT } from './i18n.js';

/**
 * Phần đọc được trong `core.meta.about` mà chân trang dùng.
 * @bizcity-role CTR UIX
 */
export interface AboutLike { openSilk?: { version?: string } }

/**
 * [2026-12-28 05:21 PM Johnny Chu - Chu Hoàng Anh] BRAND-V2 — nhãn hiển thị nay là "Open Backend phiên bản x"; tên `OpenSilkFooter` / `openSilkLabel` / trường `openSilk` giữ nguyên (API).
 * Hàm thuần: "Open Backend phiên bản 0.7.0"; thiếu số ⇒ chuỗi rỗng (không hiện "phiên bản undefined").
 * @bizcity-role UIX
 */
export function openSilkLabel(about: AboutLike | null | undefined, t: ShellT = shellT): string {
  const v = about?.openSilk?.version?.trim();
  return v ? t('footer.version', { version: v }) : '';
}

const STYLE = { display: 'flex', justifyContent: 'flex-end', padding: '4px 16px', fontSize: 12, lineHeight: '16px', color: 'var(--muted-foreground, #5c6b84)' } as const;

/**
 * Page footer showing the Open Backend version read from `core.meta.about` (or `initial`), preceded by the inspector bar unless `inspector` is false.
 * Renders exactly one root element (`<footer class="bz-footer">`) that holds both, so a grid layout only has to span `footer`.
 * `inspectorInitial` pre-renders the bar (server render, snapshots, tests), like `InspectorBar`'s `initial`.
 * @bizcity-role UIX TRS
 */
export function OpenSilkFooter({ call, initial, inspector = true, inspectorInitial, errorActions }: { call: Call; initial?: AboutLike; inspector?: boolean; inspectorInitial?: InspectorInitial; errorActions?: HanhDongMaTraCuu[] }): ReactElement {
  const { t } = useT();
  const [about, setAbout] = useState<AboutLike | null>(initial ?? null);
  useEffect(() => {
    if (initial) return;
    let live = true;
    call('core.meta.about', {}).then((r) => { if (live) setAbout((r?.data ?? r) as AboutLike); }).catch(() => { /* giữ chỗ trống */ });
    return () => { live = false; };
  }, [call, initial]);
  const label = openSilkLabel(about, t);
  // [2026-12-27 01:27 PM Johnny Chu - Chu Hoàng Anh] L-256 — một phần tử gốc: trước đây Fragment (thanh + footer anh em) ⇒ thanh Bàn soi rơi vào một ô của lưới app (open-kiot, examples/web)
  return (
    <footer className="bz-footer">
      {inspector ? <InspectorBar call={call} auto initial={inspectorInitial} errorActions={errorActions} /> : null}
      <KhayMaTraCuu actions={errorActions} />
      <div className="bz-footer-line" style={STYLE}>
        <small className="bz-version" title={label || undefined}>{label || ' '}</small>
      </div>
    </footer>
  );
}
