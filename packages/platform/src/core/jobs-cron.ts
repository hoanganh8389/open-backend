// @bizcity-layer P events
// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2 cron (chủ quyết 2026-12-29, PHASE-009 Q009-29): biểu thức cron 5 trường cho defineSchedule.
/**
 * CRON CHO LỊCH — hàm thuần, không CSDL, không hẹn giờ. jobs.ts dùng để biết lượt nào đến hạn ở mỗi nhịp đồng hồ (tickClock, 60 s).
 *
 *   every: { cron: 'm h dom mon dow', tz?: '<IANA>', missed?: 'latest' | 'skip' }
 *     - 5 trường, độ phân giải 1 phút: phút 0–59 · giờ 0–23 · ngày 1–31 · tháng 1–12 · thứ 0–7 (0 và 7 = Chủ nhật). Mỗi trường: `*`, `a`, `a-b`,
 *       `*\/n`, `a-b/n`, `a/n`, nối bằng dấu phẩy. Không có giây, không tên tháng / thứ, không `@reboot`, không `L`/`W`/`#`.
 *     - ngày-trong-tháng và thứ cùng bị giới hạn ⇒ khớp khi MỘT trong hai khớp (luật cron cổ điển); một bên là `*` ⇒ chỉ bên kia quyết.
 *     - tz mặc định CLOCK_TZ (giờ Việt Nam). Giờ địa phương KHÔNG TỒN TẠI (nhảy giờ mùa xuân) ⇒ bỏ qua; giờ LẶP (lùi giờ mùa thu) ⇒ chạy MỘT lần
 *       (khoá lượt = giờ địa phương `YYYY-MM-DDTHH:MM`, lần đầu thắng).
 *     - missed (lượt lỡ khi tiến trình dừng):
 *         'latest' (mặc định): chỉ bù lượt LỠ GẦN NHẤT, nếu nó còn trong một chu kỳ (khoảng cách tới lượt trước nó) và không quá 24 giờ; run.kind = 'catch-up'.
 *         'skip': không bù; chỉ lượt đúng giờ (trễ ≤ GRACE_MS do nhịp đồng hồ).
 *         'all' KHÔNG BAO GIỜ được (tránh bão lượt).
 */
import { CLOCK_TZ } from './events.js';

/**
 * Missed-slot policy of a cron schedule: `latest` catches up the latest missed slot (within one period, at most 24 h); `skip` never catches up.
 * @bizcity-role CTR RNT
 */
export type CronMissed = 'latest' | 'skip';
/**
 * Cron cadence of a schedule: 5-field expression, optional IANA time zone (default `CLOCK_TZ`) and missed-slot policy (default `latest`).
 * @bizcity-role CTR RNT
 */
export interface CronEvery { cron: string; tz?: string; missed?: CronMissed }

/** Một lượt cron: khoá giờ địa phương `YYYY-MM-DDTHH:MM`, thời điểm UTC đầu tiên của phút đó, cách chạy. */
export interface CronSlot { slot: string; at: Date; kind: 'clock' | 'catch-up' }

/** Trễ cho phép của nhịp đồng hồ (tickClock chạy mỗi 60 s, có thể chậm): lượt trong khoảng này vẫn là đúng giờ. */
export const CRON_GRACE_MS = 2 * 60_000;
/** Trần cửa sổ bù lượt lỡ. */
export const CRON_MAX_CATCH_UP_MS = 24 * 3600_000;

interface Field { set: Set<number>; star: boolean }
/** Biểu thức cron đã phân tích. */
export interface CronSpec { minute: Field; hour: Field; dom: Field; month: Field; dow: Field }

const RANGES: [string, number, number][] = [['phút', 0, 59], ['giờ', 0, 23], ['ngày', 1, 31], ['tháng', 1, 12], ['thứ', 0, 7]];

function parseField(text: string, name: string, lo: number, hi: number): Field {
  const set = new Set<number>();
  const bad = (m: string) => new Error(`cron: trường ${name} "${text}" ${m}`);
  for (const part of text.split(',')) {
    const m = /^(\*|(\d+)(?:-(\d+))?)(?:\/(\d+))?$/.exec(part);
    if (!m) throw bad('sai khuôn (dùng *, a, a-b, */n, a-b/n, a/n)');
    let a = lo; let b = hi;
    if (m[2] !== undefined) { a = Number(m[2]); b = m[3] !== undefined ? Number(m[3]) : (m[4] !== undefined ? hi : a); }
    const step = m[4] !== undefined ? Number(m[4]) : 1;
    if (a < lo || b > hi || a > b) throw bad(`ngoài khoảng ${lo}–${hi}`);
    if (!Number.isInteger(step) || step < 1) throw bad('bước phải ≥ 1');
    for (let v = a; v <= b; v += step) set.add(v);
  }
  return { set, star: text === '*' };
}

/**
 * Parse a 5-field cron expression (minute hour day-of-month month day-of-week); throws a Vietnamese error on a bad field. Day-of-week 7 = Sunday = 0.
 * @bizcity-role POL RNT
 */
export function parseCron(expr: string): CronSpec {
  const parts = String(expr ?? '').trim().split(/\s+/);
  if (parts.length !== 5) throw new Error(`cron: cần đúng 5 trường (phút giờ ngày tháng thứ), có ${parts.length}: "${expr}"`);
  const [minute, hour, dom, month, dow] = parts.map((p, i) => parseField(p, RANGES[i]![0], RANGES[i]![1], RANGES[i]![2])) as [Field, Field, Field, Field, Field];
  if (dow.set.has(7)) { dow.set.delete(7); dow.set.add(0); }
  return { minute, hour, dom, month, dow };
}

const fmts = new Map<string, Intl.DateTimeFormat>();
/**
 * Throw when `tz` is not a valid IANA time zone.
 * @bizcity-role POL
 */
export function checkTimeZone(tz: string): void {
  try { fmt(tz); } catch { throw new Error(`cron: múi giờ "${tz}" không hợp lệ (dùng tên IANA, vd Asia/Ho_Chi_Minh)`); }
}
function fmt(tz: string): Intl.DateTimeFormat {
  let f = fmts.get(tz);
  if (!f) { f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }); fmts.set(tz, f); }
  return f;
}
/** Giờ địa phương của một thời điểm ở múi `tz`: khoá `YYYY-MM-DDTHH:MM` và các trường để so cron. */
export function localMinute(at: Date, tz: string): { slot: string; month: number; day: number; hour: number; minute: number; dow: number } {
  const p = Object.fromEntries(fmt(tz).formatToParts(at).map((x) => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`;
  return { slot: `${date}T${p.hour}:${p.minute}`, month: Number(p.month), day: Number(p.day), hour: Number(p.hour), minute: Number(p.minute), dow: new Date(`${date}T00:00:00Z`).getUTCDay() };
}

/**
 * Whether a local minute matches the cron spec (classic rule: restricted day-of-month and day-of-week match on either).
 * @bizcity-role POL
 */
export function cronMatches(spec: CronSpec, t: { month: number; day: number; hour: number; minute: number; dow: number }): boolean {
  if (!spec.minute.set.has(t.minute) || !spec.hour.set.has(t.hour) || !spec.month.set.has(t.month)) return false;
  const d = spec.dom.set.has(t.day); const w = spec.dow.set.has(t.dow);
  if (spec.dom.star && spec.dow.star) return true;
  if (spec.dom.star) return w;
  if (spec.dow.star) return d;
  return d || w;
}

/**
 * Cron slots with a first UTC instant in `(from, to]`, ascending, one per local minute (a repeated local time keeps its first instant; a nonexistent one never appears).
 * @bizcity-role POL
 */
export function cronSlots(spec: CronSpec, tz: string, from: Date, to: Date): { slot: string; at: Date }[] {
  const out: { slot: string; at: Date }[] = [];
  const seen = new Set<string>();
  for (let t = Math.floor(from.getTime() / 60_000) * 60_000 + 60_000; t <= to.getTime(); t += 60_000) {
    const at = new Date(t);
    const l = localMinute(at, tz);
    if (seen.has(l.slot) || !cronMatches(spec, l)) continue;
    // Giờ lặp (lùi giờ): một phút địa phương có hai thời điểm UTC; lần đầu đã ra ở bước trước thì lần sau bỏ. Phải nhìn cả trước cửa sổ.
    if (localMinute(new Date(t - 3600_000), tz).slot === l.slot || localMinute(new Date(t - 1800_000), tz).slot === l.slot) continue;
    seen.add(l.slot);
    out.push({ slot: l.slot, at });
  }
  return out;
}

/**
 * Slots of a cron schedule due at `now`: on-time slots (at most `CRON_GRACE_MS` late) as `clock`; with `missed: 'latest'` also the latest missed slot
 * as `catch-up` when it is within one period (gap to the slot before it) and at most 24 h old. Firing is made at-most-once by the caller's dedupe key.
 * @bizcity-role POL RNT
 */
export function cronDue(every: CronEvery, now: Date, spec: CronSpec = parseCron(every.cron)): CronSlot[] {
  const tz = every.tz ?? CLOCK_TZ;
  const slots = cronSlots(spec, tz, new Date(now.getTime() - CRON_MAX_CATCH_UP_MS), now);
  const onTime = slots.filter((s) => now.getTime() - s.at.getTime() < CRON_GRACE_MS).map((s) => ({ ...s, kind: 'clock' as const }));
  if ((every.missed ?? 'latest') === 'skip' || !slots.length) return onTime;
  const latest = slots[slots.length - 1]!;
  if (onTime.some((s) => s.slot === latest.slot)) return onTime;
  const prev = slots.length > 1 ? slots[slots.length - 2]! : null;
  const period = Math.min(prev ? latest.at.getTime() - prev.at.getTime() : CRON_MAX_CATCH_UP_MS, CRON_MAX_CATCH_UP_MS);
  return now.getTime() - latest.at.getTime() <= period ? [...onTime, { ...latest, kind: 'catch-up' as const }] : onTime;
}
