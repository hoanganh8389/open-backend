// @bizcity-layer P events
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-02 10:30 PM Johnny Chu - Chu Hoàng Anh] KHUNG-JOB-1 — việc nền theo yêu cầu + việc định kỳ cho module (đánh giá độ trưởng thành 2026-12-02, chủ duyệt làm).
/**
 * VIỆC NỀN + VIỆC ĐỊNH KỲ — lớp khai báo trên outbox + đồng hồ sẵn có (core/events.ts). Không bảng mới, không setInterval (SC-EVT-1:
 * startEventRuntime là chỗ hẹn giờ duy nhất). Mỗi việc là một subscriber ⇒ kế thừa: một giao dịch mỗi lượt, thử lại giãn nhịp, dead,
 * module tắt ở đơn vị ⇒ skipped, chống trùng giữa nhiều tiến trình, phát lại (core.events.replay), số đo outbox.
 *
 *   defineSchedule({ id, module, every, handle })   việc định kỳ cho TỪNG đơn vị theo giờ Việt Nam:
 *       every = 'hourly' | 'daily' (một lần / ngày, từ 01:00) | { dailyAt: 0–23 } | { weekly: 1–7 (thứ Hai = 1), at?: 0–23 } | { monthly: 1–28, at?: 0–23 }
 *       có `at` ⇒ nghe đồng hồ giờ và chỉ chạy đúng giờ đó; không ⇒ nghe đồng hồ ngày. "Chạy ngay" = sự kiện `<id>.run-requested`.
 *       Các lượt của một lịch trong một đơn vị đi chung subject `clock` ⇒ GIỮ THỨ TỰ: lượt lỗi đang chờ thử lại thì lượt sau của đơn vị đó chờ
 *       (không chạy vượt); thử lại xong ⇒ lượt sau chạy tiếp. Lượt dead ⇒ lượt sau bị chặn tới khi phát lại / xử lý (xem core.jobs.list: dead).
 *   defineJob({ id, module, input?, retry?, timeoutMs?, handle }) ⇒ { enqueue(trx, { tenantId, data, key?, subject? }) }
 *       việc nền theo yêu cầu, ghi CÙNG giao dịch của người gọi (giao dịch huỷ ⇒ không có việc); `key` chống xếp trùng trong đơn vị;
 *       `subject` giữ thứ tự giữa các việc cùng subject (mặc định mỗi việc một subject ⇒ chạy song song được).
 *   registerJobs([...])          đăng ký subscriber của các việc (app gọi lúc khởi động, như registerSubscribers).
 *   listJobDefs()                mọi việc đã khai (màn Việc nền: core.jobs.list).
 */
import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { z } from 'zod';
import type { Db } from '../db/client.js';
import { CLOCK_TZ, defineSubscriber, emitEvent, listSubscribers, localClock, registerClockSource, registerSubscribers, type EventActorKind, type EventEnvelope, type SubscriberContext, type SubscriberDef } from './events.js';
import { withKnownTenant } from './security/tenant-bind.js';
import { Errors } from './errors.js';
import { checkTimeZone, cronDue, parseCron, type CronEvery } from './jobs-cron.js';

/**
 * Schedule cadence: `hourly`, `daily`, daily at an hour, weekly on a weekday or monthly on a day, optionally at an hour.
 * @bizcity-role CTR RNT
 */
export type ScheduleEvery = 'hourly' | 'daily' | { dailyAt: number } | { weekly: number; at?: number } | { monthly: number; at?: number } | CronEvery; // [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2: thêm cron
/**
 * Run descriptor passed to a schedule handler: trigger kind (`clock` or `manual`), local date and hour, timestamp and who triggered it.
 * @bizcity-role CTR RNT
 */
// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2: lượt cron mang `minute` + `slot` (giờ địa phương); lượt bù lượt lỡ có kind 'catch-up' (chỉ lịch cron, missed: 'latest')
export interface ScheduleRun { kind: 'clock' | 'manual' | 'catch-up'; date: string; hour: number; at: string; by: string; minute?: number; slot?: string }
/**
 * Definition of a recurring schedule for `defineSchedule`: `<module>.<name>` id, module, cadence `every`, label, retry policy and `handle(ctx, run)`.
 * @bizcity-role CTR RNT
 */
export interface ScheduleDef {
  /** `<module>.<tên>` — cũng là mã consumer (đổi = mất lịch sử). */
  id: string;
  module: string;
  every: ScheduleEvery;
  label?: string;
  retry?: SubscriberDef['retry'];
  // [2026-12-28 06:38 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2
  /** Trần thời gian một lượt (ms) — xem SubscriberDef.timeoutMs. */
  timeoutMs?: number;
  handle(ctx: SubscriberContext, run: ScheduleRun): Promise<void>;
}
/**
 * Definition of a background job for `defineJob`: `<module>.<name>` id, module, label, optional zod `input`, retry policy and `handle` callback.
 * @bizcity-role CTR RNT
 */
export interface JobDef<I> {
  id: string;
  module: string;
  label?: string;
  /** Khuôn dữ liệu của việc (kiểm lúc xếp việc VÀ lúc chạy). */
  input?: z.ZodType<I>;
  retry?: SubscriberDef['retry'];
  // [2026-12-28 06:38 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2
  /** Trần thời gian một lượt (ms) — xem SubscriberDef.timeoutMs. */
  timeoutMs?: number;
  handle(ctx: SubscriberContext, data: I, event: EventEnvelope): Promise<void>;
}
// [2026-12-02 11:41 PM Johnny Chu - Chu Hoàng Anh] KHUNG-JOB-2 — runAt (mốc tuyệt đối) / delayMs (trễ): chạy không sớm hơn mốc; tối đa 366 ngày tới; không đồng thời cả hai
/**
 * Input for `JobHandle.enqueue`: tenant, job data, optional dedupe `key`, subject, actor, and either `runAt` or `delayMs` to defer execution.
 * @bizcity-role CTR RNT
 */
export interface EnqueueInput<I> { tenantId: string; data: I; key?: string; subject?: string; actor?: { kind: EventActorKind; id: string }; runAt?: Date | string; delayMs?: number }
/**
 * Maximum deferral of an enqueued job (366 days in milliseconds); larger `runAt` / `delayMs` values throw.
 * @bizcity-role RNT GRD
 */
export const JOB_MAX_DELAY_MS = 366 * 86_400_000;
/**
 * Handle returned by `defineJob`: id, queued event type and subscriber, plus `enqueue` (inside a transaction, deduped by key) and `cancel` of a not-yet-run job.
 * @bizcity-role CTR RNT
 */
export interface JobHandle<I> {
  readonly id: string;
  readonly type: string;
  readonly subscriber: SubscriberDef;
  /** Xếp một việc trong giao dịch `trx`. Trả mã sự kiện, hoặc null khi `key` đã xếp trước đó trong đơn vị. */
  enqueue(trx: Db, input: EnqueueInput<I>): Promise<string | null>;
  /** [2026-12-02 11:41 PM Johnny Chu - Chu Hoàng Anh] KHUNG-JOB-2 — huỷ một việc CHƯA chạy (đang chờ, chưa thử lần nào): ghi skipped + lý do, không xoá. Trả true khi huỷ được. */
  cancel(trx: Db, tenantId: string, eventId: string, reason?: string): Promise<boolean>;
}
/**
 * Registry view of a job or schedule: id, module, kind, label, schedule cadence (`every`) and the event types it listens on.
 * @bizcity-role CTR TRS
 */
export interface JobInfo { id: string; module: string; kind: 'job' | 'schedule'; label: string; every: ScheduleEvery | null; on: string[] }

const ID_RE = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/;
const HOURLY = 'bizcity.clock.hourly';
const DAILY = 'bizcity.clock.daily';
const defs = new Map<string, { info: JobInfo; sub: SubscriberDef }>();

function checkId(kind: string, id: string, module: string): void {
  if (!ID_RE.test(id)) throw new Error(`${kind} "${id}" phải dạng <module>.<tên> (chữ thường, số, -)`);
  if (!id.startsWith(`${module}.`)) throw new Error(`${kind} ${id} phải bắt đầu "${module}."`);
}
const intIn = (v: unknown, lo: number, hi: number) => Number.isInteger(v) && (v as number) >= lo && (v as number) <= hi;

/** Lịch có nghe đồng hồ giờ (có giờ chạy cụ thể) không, và giờ đó. */
function hourOf(every: ScheduleEvery): number | null {
  if (every === 'hourly' || every === 'daily' || isCron(every)) return null;
  if ('dailyAt' in every) return every.dailyAt;
  return every.at ?? null;
}
const isCron = (every: ScheduleEvery): every is CronEvery => typeof every === 'object' && every !== null && 'cron' in every;
// [2026-12-31 04:31 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-DEBT jobs — checkEvery tách hai nhánh (cron / lịch theo ngày); cùng thứ tự kiểm, cùng chữ lỗi (vi phân: diff-jobs)
/** Lỗi của lịch cron, hoặc null. */
function cronEveryError(every: CronEvery): string | null {
  // [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2: cron 5 trường; tz IANA; missed chỉ 'latest' | 'skip' ('all' không bao giờ được)
  try { parseCron(every.cron); if (every.tz !== undefined) checkTimeZone(every.tz); } catch (e) { return (e as Error).message; }
  if (every.missed !== undefined && every.missed !== 'latest' && every.missed !== 'skip') return `missed phải là 'latest' hoặc 'skip' (không có 'all': tránh bão lượt), có "${String(every.missed)}"`;
  return null;
}
/** Lỗi của lịch { dailyAt } | { weekly, at? } | { monthly, at? }, hoặc null. */
function calendarEveryError(every: Exclude<ScheduleEvery, 'hourly' | 'daily' | CronEvery>): string | null {
  if ('dailyAt' in every) return intIn(every.dailyAt, 0, 23) ? null : 'dailyAt phải là giờ 0–23';
  if ('weekly' in every) { if (!intIn(every.weekly, 1, 7)) return 'weekly phải là thứ 1–7 (thứ Hai = 1)'; }
  else if ('monthly' in every) { if (!intIn(every.monthly, 1, 28)) return 'monthly phải là ngày 1–28 (ngày 29–31 không có ở mọi tháng)'; }
  else return 'every không rõ';
  return every.at !== undefined && !intIn(every.at, 0, 23) ? 'at phải là giờ 0–23' : null;
}
function checkEvery(id: string, every: ScheduleEvery): void {
  if (every === 'hourly' || every === 'daily') return;
  if (typeof every !== 'object' || every === null) throw new Error(`Lịch ${id}: every phải là hourly | daily | { dailyAt } | { weekly, at? } | { monthly, at? } | { cron, tz?, missed? }`);
  const m = isCron(every) ? cronEveryError(every) : calendarEveryError(every);
  if (m !== null) throw new Error(`Lịch ${id}: ${m}`);
}
/** Thứ trong tuần theo ISO (thứ Hai = 1 … Chủ nhật = 7) của một ngày YYYY-MM-DD. */
const isoDow = (date: string) => { const d = new Date(`${date}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
// [2027-01-01 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 — lịch có giờ cụ thể = cron tương đương (phút 0, giờ VN). Nghe đồng hồ giờ thì giờ nào đồng hồ không điểm
//   (máy tắt, lượt bị bỏ) là mất lượt của ngày đó; qua nguồn cron thì lượt lỡ gần nhất (≤ 24 h, trong một chu kỳ) chạy bù một lần.
/** Biểu thức cron của lịch { dailyAt } | { weekly, at } | { monthly, at }, hoặc null khi lịch không có giờ cụ thể. */
function calendarCron(every: ScheduleEvery): string | null {
  const h = hourOf(every);
  if (h === null || typeof every !== 'object' || isCron(every)) return null;
  if ('dailyAt' in every) return `0 ${h} * * *`;
  if ('weekly' in every) return `0 ${h} * * ${every.weekly % 7}`; // ISO Chủ nhật = 7 ⇒ cron 0
  return `0 ${h} ${every.monthly} * *`;
}

/**
 * Lịch có đến hạn ở (ngày, giờ) của sự kiện đồng hồ không. Hàm thuần (test trực tiếp).
 * @bizcity-role POL RNT
 */
export function scheduleDue(every: ScheduleEvery, clock: { type: string; date: string; hour: number }): boolean {
  if (isCron(every)) return false; // lịch cron không nghe đồng hồ giờ / ngày — đến hạn theo cronDue
  if (every === 'hourly') return clock.type === HOURLY;
  if (every === 'daily') return clock.type === DAILY;
  // [2026-12-31 04:31 PM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-DEBT jobs — đúng đồng hồ (giờ cụ thể ⇒ đồng hồ giờ đúng giờ đó; không giờ ⇒ đồng hồ ngày) gom một biểu thức
  const h = hourOf(every);
  if (h !== null ? clock.type !== HOURLY || clock.hour !== h : clock.type !== DAILY) return false;
  if ('dailyAt' in every) return true;
  if ('weekly' in every) return isoDow(clock.date) === every.weekly;
  return Number(clock.date.slice(8, 10)) === every.monthly;
}

// [2026-12-31 04:42 AM Johnny Chu - Chu Hoàng Anh] OB-L2 LEAN-CLONE K2 — lượt "chạy ngay" (manual) dùng chung cho lịch giờ / ngày và lịch cron (trước: hai bản chép — jscpd); cùng ScheduleRun như trước
function runManual(def: ScheduleDef, ctx: SubscriberContext, e: EventEnvelope, by: string | undefined): Promise<void> {
  const { date, hour } = localClock(new Date(e.occurredAt));
  return def.handle(ctx, { kind: 'manual', date, hour, at: e.occurredAt, by: by ?? e.actor.id });
}

/**
 * Define a recurring schedule as a subscriber on the hourly / daily clock events and `<id>.run-requested`; the handler runs only when `scheduleDue` matches.
 * @bizcity-role RNT EVT
 */
export function defineSchedule(def: ScheduleDef): SubscriberDef {
  checkId('Lịch', def.id, def.module);
  checkEvery(def.id, def.every);
  if (isCron(def.every)) return defineCronSchedule(def, def.every);
  const asCron = calendarCron(def.every);
  if (asCron !== null) return defineCronSchedule(def, { cron: asCron, missed: 'latest' }, def.every); // [2027-01-01 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397
  const clockType = def.every === 'hourly' || hourOf(def.every) !== null ? HOURLY : DAILY;
  const manual = `${def.id}.run-requested`;
  const sub = defineSubscriber({
    id: def.id, module: def.module, on: [clockType, manual], ...(def.retry ? { retry: def.retry } : {}), ...(def.timeoutMs !== undefined ? { timeoutMs: def.timeoutMs } : {}), // [2026-12-28 06:38 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2
    async handle(ctx, e) {
      const d = e.data as { at?: string; date?: string; hour?: number; by?: string };
      if (e.type === manual) return runManual(def, ctx, e, d.by);
      const date = d.date ?? localClock(new Date(e.occurredAt)).date;
      const hour = typeof d.hour === 'number' ? d.hour : localClock(new Date(e.occurredAt)).hour;
      if (!scheduleDue(def.every, { type: e.type, date, hour })) return;
      return def.handle(ctx, { kind: 'clock', date, hour, at: d.at ?? e.occurredAt, by: 'clock' });
    },
  });
  defs.set(def.id, { info: { id: def.id, module: def.module, kind: 'schedule', label: def.label ?? def.id, every: def.every, on: sub.on }, sub });
  return sub;
}

// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2: lịch cron = subscriber nghe `<id>.fire` (+ `<id>.run-requested`); lượt đến hạn phát từ tickClock qua registerClockSource
//   (không hẹn giờ mới, không bảng mới). Mỗi (đơn vị, lượt) một sự kiện, dedupeKey `<id>.fire:<slot>` ⇒ tối đa một lần qua nhiều tiến trình / khởi động lại.
//   Gắn đơn vị: tickClock phát cho từng đơn vị đang hoạt động; dispatcher giao trong đơn vị đó (deliverInTenant). Tạm dừng = tắt module ở đơn vị (skipped).
// [2027-01-01 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 — calendar: lịch gốc { dailyAt } | { weekly, at } | { monthly, at } (hiện trong danh sách, chạy lượt đồng hồ giờ còn chờ từ bản cũ).
function defineCronSchedule(def: ScheduleDef, every: CronEvery, calendar?: ScheduleEvery): SubscriberDef {
  const spec = parseCron(every.cron);
  const fire = `${def.id}.fire`;
  const manual = `${def.id}.run-requested`;
  const sub = defineSubscriber({
    id: def.id, module: def.module, on: [fire, manual], ...(def.retry ? { retry: def.retry } : {}), ...(def.timeoutMs !== undefined ? { timeoutMs: def.timeoutMs } : {}),
    async handle(ctx, e) {
      const d = e.data as { at?: string; slot?: string; kind?: string; by?: string };
      if (e.type === manual) return runManual(def, ctx, e, d.by);
      // [2027-01-01 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 — lượt đồng hồ giờ còn chờ từ trước khi nâng cấp: chạy như cũ.
      if (calendar && e.type === HOURLY) return runLegacyHourly(def, calendar, ctx, e);
      const slot = String(d.slot ?? '');
      // [2027-01-01 06:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 (option) — hai điều kiện bỏ lượt bù của lịch có giờ gom một hàm (độ phức tạp của handle)
      if (calendar && d.kind === 'catch-up' && await skipCalendarCatchUp(ctx, { consumer: def.id, eventId: e.id, slot, slotAt: d.at ?? e.occurredAt })) return;
      return def.handle(ctx, { kind: d.kind === 'catch-up' ? 'catch-up' : 'clock', date: slot.slice(0, 10), hour: Number(slot.slice(11, 13)), minute: Number(slot.slice(14, 16)), slot, at: d.at ?? e.occurredAt, by: 'clock' });
    },
  });
  registerClockSource({
    type: fire,
    due: (now) => cronDue(every, now, spec).map((s) => ({ key: s.slot, data: { slot: s.slot, at: s.at.toISOString(), kind: s.kind, tz: every.tz ?? CLOCK_TZ } })),
  });
  defs.set(def.id, { info: { id: def.id, module: def.module, kind: 'schedule', label: def.label ?? def.id, every: calendar ?? every, on: sub.on }, sub });
  return sub;
}

// [2027-01-01 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 — lượt đồng hồ giờ (bizcity.clock.hourly) của lịch có giờ, xếp trước khi nâng cấp: cùng luật scheduleDue như bản cũ.
function runLegacyHourly(def: ScheduleDef, calendar: ScheduleEvery, ctx: SubscriberContext, e: EventEnvelope): Promise<void> | undefined {
  const d = e.data as { at?: string; date?: string; hour?: number };
  const local = localClock(new Date(e.occurredAt));
  const date = d.date ?? local.date;
  const hour = typeof d.hour === 'number' ? d.hour : local.hour;
  if (!scheduleDue(calendar, { type: HOURLY, date, hour })) return undefined;
  return def.handle(ctx, { kind: 'clock', date, hour, at: d.at ?? e.occurredAt, by: 'clock' });
}

// [2027-01-01 05:37 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 — ngày nâng cấp: lượt bù của cron trùng giờ mà đường đồng hồ giờ cũ đã chạy xong ⇒ không chạy lần hai.
async function ranOnLegacyClock(ctx: SubscriberContext, consumer: string, slot: string): Promise<boolean> {
  const r = await sql<{ n: number }>`
    SELECT 1 AS n FROM event_outbox o JOIN event_deliveries d ON d.event_id = o.id AND d.consumer = ${consumer}
     WHERE o.tenant_id = ${ctx.tenantId} AND o.dedupe_key = ${`${HOURLY}:${slot.slice(0, 13)}`} AND d.status = 'done' LIMIT 1`.execute(ctx.tx);
  return r.rows.length > 0;
}

// [2027-01-01 06:16 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 (option) — lượt bù của lịch có giờ bị bỏ khi đường đồng hồ giờ cũ đã chạy lượt đó (ngày nâng cấp), hoặc khi lịch chưa được biết ở
//   đơn vị trước lượt đó (bản cài mới / đơn vị mới khởi động sau giờ chạy: không chạy bù lượt của hôm đó).
async function skipCalendarCatchUp(ctx: SubscriberContext, { consumer, eventId, slot, slotAt }: { consumer: string; eventId: string; slot: string; slotAt: string }): Promise<boolean> {
  return await ranOnLegacyClock(ctx, consumer, slot) || !(await knownBeforeSlot(ctx, consumer, eventId, slotAt));
}

// [2027-01-01 06:07 PM Johnny Chu - Chu Hoàng Anh] OB-L3 L-397 (option) — lịch đã nhận một sự kiện đồng hồ (giờ cũ hoặc lượt cron) có mốc `at` không muộn hơn lượt này chưa (trừ chính sự kiện đang giao).
async function knownBeforeSlot(ctx: SubscriberContext, consumer: string, eventId: string, slotAt: string): Promise<boolean> {
  const r = await sql<{ n: number }>`
    SELECT 1 AS n FROM event_deliveries d JOIN event_outbox o ON o.id = d.event_id
     WHERE d.consumer = ${consumer} AND d.tenant_id = ${ctx.tenantId} AND d.event_id <> ${eventId}::uuid
       AND o.data ? 'at' AND (o.data->>'at')::timestamptz <= ${slotAt}::timestamptz LIMIT 1`.execute(ctx.tx);
  return r.rows.length > 0;
}

/**
 * Define a background job backed by an outbox event `<id>.queued` and subscriber; returns a `JobHandle` whose `enqueue` validates input and delay limits.
 * @bizcity-role RNT EVT
 */
export function defineJob<I = Record<string, unknown>>(def: JobDef<I>): JobHandle<I> {
  checkId('Việc', def.id, def.module);
  const type = `${def.id}.queued`;
  const parse = (v: unknown): I => {
    if (!def.input) return v as I;
    const r = def.input.safeParse(v);
    if (!r.success) throw new Error(`Việc ${def.id}: dữ liệu sai khuôn ở ${r.error.issues[0]?.path.join('.') || '(gốc)'}: ${r.error.issues[0]?.message}`);
    return r.data;
  };
  const sub = defineSubscriber({
    id: def.id, module: def.module, on: [type], ...(def.retry ? { retry: def.retry } : {}), ...(def.timeoutMs !== undefined ? { timeoutMs: def.timeoutMs } : {}), // [2026-12-28 06:38 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2
    handle: (ctx, e) => def.handle(ctx, parse(e.data), e),
  });
  defs.set(def.id, { info: { id: def.id, module: def.module, kind: 'job', label: def.label ?? def.id, every: null, on: [type] }, sub });
  return {
    id: def.id, type, subscriber: sub,
    enqueue(trx, input) {
      const data = parse(input.data);
      if (data === null || typeof data !== 'object' || Array.isArray(data)) throw new Error(`Việc ${def.id}: dữ liệu phải là đối tượng`);
      // [2026-12-02 11:41 PM Johnny Chu - Chu Hoàng Anh] KHUNG-JOB-2 — kiểm hẹn giờ
      if (input.runAt !== undefined && input.delayMs !== undefined) throw new Error(`Việc ${def.id}: chọn runAt hoặc delayMs, không cả hai`);
      let notBefore: Date | undefined;
      if (input.runAt !== undefined) {
        notBefore = input.runAt instanceof Date ? input.runAt : new Date(input.runAt);
        if (Number.isNaN(notBefore.getTime())) throw new Error(`Việc ${def.id}: runAt không phải thời điểm hợp lệ`);
        if (notBefore.getTime() - Date.now() > JOB_MAX_DELAY_MS) throw new Error(`Việc ${def.id}: runAt quá 366 ngày tới`);
      }
      if (input.delayMs !== undefined && (!Number.isInteger(input.delayMs) || input.delayMs < 0 || input.delayMs > JOB_MAX_DELAY_MS)) {
        throw new Error(`Việc ${def.id}: delayMs phải là số nguyên 0 – 366 ngày`);
      }
      return emitEvent(trx, {
        ...(notBefore ? { notBefore } : {}), ...(input.delayMs ? { delayMs: input.delayMs } : {}),
        tenantId: input.tenantId, type, subject: input.subject ?? `job:${def.id}:${randomUUID()}`, source: def.module,
        actor: input.actor ?? { kind: 'system', id: def.module }, data: data as Record<string, unknown>,
        ...(input.key ? { dedupeKey: `${type}:${input.key}` } : {}),
      });
    },
    async cancel(trx, tenantId, eventId, reason) {
      // [2026-12-29 02:25 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-264: gắn đơn vị tường minh như enqueue (emitEvent). Trước đây chạy ngoài yêu cầu thì RLS (0039, đóng khi rỗng) lọc hết dòng ⇒ trả false im lặng = "đã chạy rồi", việc vẫn chạy.
      const r = await withKnownTenant(trx, String(tenantId), () => sql`UPDATE event_deliveries SET status = 'skipped', done_at = clock_timestamp(), last_error = ${('huỷ: ' + (reason ?? 'không chạy nữa')).slice(0, 500)}
         WHERE tenant_id = ${tenantId} AND consumer = ${def.id} AND event_id = ${eventId}::uuid AND status = 'pending' AND attempts = 0 AND consumed_at IS NULL`.execute(trx));
      return Number(r.numAffectedRows ?? 0) > 0;
    },
  };
}

/**
 * Đăng ký subscriber của các việc / lịch (cùng luật registerSubscribers: cùng đối tượng thì bỏ qua, khác đối tượng cùng id ⇒ lỗi).
 * @bizcity-role RNT EVT
 */
export function registerJobs(items: readonly (SubscriberDef | JobHandle<unknown>)[]): void {
  registerSubscribers(items.map((x) => ('subscriber' in x ? x.subscriber : x)));
}

/**
 * Return every defined job and schedule as `JobInfo`, sorted by id.
 * @bizcity-role RNT TRS
 */
export const listJobDefs = (): JobInfo[] => [...defs.values()].map((d) => d.info).sort((a, b) => a.id.localeCompare(b.id));
/**
 * Return the registered `JobInfo` for a job or schedule id, or undefined.
 * @bizcity-role RNT TRS
 */
export const jobDefOf = (id: string): JobInfo | undefined => defs.get(id)?.info;

/**
 * Result of `cancelPendingRun`: cancelled, not found in this tenant, or no longer pending (with its status and attempts).
 * @bizcity-role CTR RNT
 */
export type CancelRunResult = { ok: true; eventId: string } | { ok: false; code: 'JOB_RUN_NOT_FOUND' } | { ok: false; code: 'JOB_RUN_NOT_PENDING'; status: string; attempts: number };
/**
 * Cancel ONE run of a job or schedule in a tenant that has not started (pending, 0 attempts, never claimed): by cron `slot` or by `eventId`.
 * Tenant-bound (RLS): another tenant's run is "not found". Never a silent false: the result says why nothing was cancelled.
 * @bizcity-role RNT GRD
 */
// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2: huỷ một lượt chờ (lượt cron theo slot), gắn đơn vị tường minh như L-264; đã nhận (started_attempts > 0) thì không huỷ
export async function cancelPendingRun(trx: Db, a: { tenantId: string; id: string; slot?: string; eventId?: string; reason: string }): Promise<CancelRunResult> {
  return withKnownTenant(trx, String(a.tenantId), async () => {
    const ev = a.slot !== undefined
      ? (await sql<{ id: string }>`SELECT id::text AS id FROM event_outbox WHERE tenant_id = ${a.tenantId} AND dedupe_key = ${`${a.id}.fire:${a.slot}`}`.execute(trx)).rows[0]?.id
      : a.eventId;
    if (!ev) return { ok: false, code: 'JOB_RUN_NOT_FOUND' } as const;
    const u = await sql<{ id: string }>`UPDATE event_deliveries SET status = 'skipped', done_at = clock_timestamp(), last_error = ${('huỷ: ' + a.reason).slice(0, 500)}
       WHERE tenant_id = ${a.tenantId} AND consumer = ${a.id} AND event_id = ${ev}::uuid AND status = 'pending' AND attempts = 0 AND started_attempts = 0 AND consumed_at IS NULL
       RETURNING event_id::text AS id`.execute(trx);
    if (u.rows[0]) return { ok: true, eventId: ev } as const;
    const d = (await sql<{ status: string; attempts: number; started: number }>`SELECT status, attempts, started_attempts AS started FROM event_deliveries
       WHERE tenant_id = ${a.tenantId} AND consumer = ${a.id} AND event_id = ${ev}::uuid`.execute(trx)).rows[0];
    if (!d) return { ok: false, code: 'JOB_RUN_NOT_FOUND' } as const;
    return { ok: false, code: 'JOB_RUN_NOT_PENDING', status: d.status, attempts: Math.max(Number(d.attempts), Number(d.started)) } as const;
  });
}

/**
 * "Chạy ngay" một lịch cho một đơn vị: phát `<id>.run-requested` trong giao dịch của người gọi.
 * Refuses with NOT_READY / `JOB_NOT_REGISTERED` when the schedule is defined but its receiver is not registered in this process (no one would take the run).
 * @bizcity-role RNT EVT
 */
export async function requestScheduleRun(trx: Db, a: { tenantId: string; id: string; actor: { kind: EventActorKind; id: string } }): Promise<string | null> {
  const d = defs.get(a.id);
  if (!d || d.info.kind !== 'schedule') return null;
  // [2026-12-30 02:00 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — L-294: a schedule is listed as soon as its module is imported (defineSchedule fills defs), but a run only waits when
  //   its subscriber is registered (emitEvent writes one delivery row per registered receiver). Unregistered ⇒ the event had no receiver: 200 + an event id,
  //   pending 0, cancel 404. Refuse before writing anything, naming the fix.
  if (!listSubscribers().includes(d.sub)) {
    throw Errors.notReady(`Lịch ${a.id} chưa được app đăng ký trong tiến trình này nên không có ai nhận lượt chạy`, {
      reason: 'JOB_NOT_REGISTERED', job: a.id,
      remedy: `Gọi registerJobs([...]) với lịch này lúc khởi động (vd registerJobs(AUTH_JOBS) cho core.auth-cleanup, registerJobs(IMPORT_JOBS) cho dọn nhập), rồi chạy lại`,
    });
  }
  return emitEvent(trx, { tenantId: a.tenantId, type: `${a.id}.run-requested`, subject: `job:${a.id}`, source: d.info.module, actor: a.actor, data: { by: a.actor.id } });
}
