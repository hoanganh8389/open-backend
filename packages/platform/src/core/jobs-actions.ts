// @bizcity-layer P view
// [2026-12-12 01:22 AM Johnny Chu - Chu Hoàng Anh] META-2 (bizcity-platform LCL-META) — TSDoc tiếng Anh cho API công khai còn thiếu mô tả + thẻ @bizcity-role; chỉ chú thích, không đổi hành vi (K0)
// [2026-12-02 10:30 PM Johnny Chu - Chu Hoàng Anh] KHUNG-JOB-1 — màn Việc nền: liệt kê việc / lịch đã khai + tình trạng giao theo đơn vị; "Chạy ngay" một lịch.
//   core.jobs.list  GET  /api/v1/jobs              (documents:read) mỗi việc / lịch: loại, nhịp, số việc chờ / đang thử lại / dead, lần xong cuối, lỗi cuối (≤ 200)
//   core.jobs.run   POST /api/v1/jobs/:id/run      (settings:write, bằng chứng, không cho trợ lý / MCP) chạy một LỊCH ngay cho đơn vị này (sự kiện <id>.run-requested)
// [2026-12-29 10:28 AM Johnny Chu - Chu Hoàng Anh] OB-L3 — OB12-R2 (chủ 2026-12-29: huỷ MỘT lượt chờ):
//   core.jobs.cancel POST /api/v1/jobs/:id/cancel  (settings:write, bằng chứng, không cho trợ lý / MCP) huỷ một lượt CHƯA chạy (chờ, 0 lần thử) của việc / lịch
//                    trong đơn vị này: { slot } (lượt cron, giờ địa phương YYYY-MM-DDTHH:MM) hoặc { eventId }. Không huỷ được ⇒ lỗi có mã + cách sửa, không bao giờ false im lặng (L-264).
// App gắn: mountActions(app, JOBS_ACTIONS) — lõi không tự mở đường.
import { sql } from 'kysely';
import { z } from 'zod';
import { defineAction, type AnyActionDef } from './actions.js';
import type { Db } from '../db/client.js';
import { Errors } from './errors.js';
import { cancelPendingRun, jobDefOf, listJobDefs, requestScheduleRun } from './jobs.js';

const Every = z.union([z.literal('hourly'), z.literal('daily'), z.object({ dailyAt: z.number() }), z.object({ weekly: z.number(), at: z.number().optional() }), z.object({ monthly: z.number(), at: z.number().optional() }),
  z.object({ cron: z.string(), tz: z.string().optional(), missed: z.enum(['latest', 'skip']).optional() })]);
const Item = z.object({
  id: z.string(), module: z.string(), kind: z.enum(['job', 'schedule']), label: z.string(), every: Every.nullable(),
  pending: z.number(), retry: z.number(), dead: z.number(), lastDoneAt: z.string().nullable(), lastError: z.string().nullable(),
});

/**
 * Action `core.jobs.list` (`GET /api/v1/jobs`) listing registered jobs and schedules with their pending, retry, dead counts, last completion and last error.
 * @bizcity-role RNT TRS
 */
export const jobsListAction = defineAction({
  id: 'core.jobs.list', title: 'Việc nền: các việc / lịch và tình trạng', permission: 'documents:read', effect: 'read', idempotency: 'natural',
  input: z.object({}),
  output: z.object({ items: z.array(Item) }),
  expose: { http: { method: 'GET', path: '/api/v1/jobs' }, mcp: true, ai: 'read' },
  async handler(ctx) {
    const all = listJobDefs();
    if (!all.length) return { items: [] };
    const rows = (await sql<{ consumer: string; pending: number; retry: number; dead: number; done: Date | null; err: string | null }>`
      SELECT consumer,
             count(*) FILTER (WHERE status = 'pending' AND attempts = 0)::int AS pending,
             count(*) FILTER (WHERE status = 'pending' AND attempts > 0)::int AS retry,
             count(*) FILTER (WHERE status = 'dead')::int AS dead,
             max(done_at) FILTER (WHERE status = 'done') AS done,
             (array_agg(last_error ORDER BY next_at DESC) FILTER (WHERE last_error IS NOT NULL))[1] AS err
        FROM event_deliveries WHERE tenant_id = ${ctx.tenant.id} AND consumer IN (${sql.join(all.map((j) => j.id))}) GROUP BY consumer`.execute(ctx.data.tx as Db)).rows;
    const by = new Map(rows.map((r) => [r.consumer, r]));
    return {
      items: all.map((j) => {
        const r = by.get(j.id);
        return { id: j.id, module: j.module, kind: j.kind, label: j.label, every: j.every, pending: r?.pending ?? 0, retry: r?.retry ?? 0, dead: r?.dead ?? 0,
          lastDoneAt: r?.done ? new Date(r.done).toISOString() : null, lastError: r?.err ? r.err.slice(0, 200) : null };
      }),
    };
  },
});

/**
 * Action `core.jobs.run` (`POST /api/v1/jobs/:id/run`) requesting an immediate run of a schedule; throws if the id is unknown or not a schedule.
 * @bizcity-role RNT
 */
export const jobsRunAction = defineAction({
  id: 'core.jobs.run', title: 'Việc nền: chạy ngay một lịch', permission: 'settings:write', effect: 'write', idempotency: 'required', sideEffects: ['settings'],
  input: z.object({ id: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'mã lịch dạng <module>.<tên>') }),
  output: z.object({ id: z.string(), eventId: z.string() }),
  expose: { http: { method: 'POST', path: '/api/v1/jobs/:id/run' }, mcp: false, ai: 'deny' },
  evidence: { objectType: 'job', objectId: (i) => i.id },
  async handler(ctx, { id }) {
    const d = jobDefOf(id);
    if (!d) throw Errors.notFound(`lịch "${id}"`);
    if (d.kind !== 'schedule') throw Errors.validation(`"${id}" là việc theo yêu cầu, không phải lịch — app xếp việc bằng enqueue`);
    const eventId = await requestScheduleRun(ctx.data.tx as Db, { tenantId: ctx.tenant.id, id, actor: { kind: ctx.actor.kind === 'apikey' ? 'apikey' : 'user', id: ctx.actor.id } });
    return { id, eventId: eventId! };
  },
});

const CancelInput = z.object({
  id: z.string().regex(/^[a-z0-9-]+(\.[a-z0-9-]+)+$/, 'mã việc / lịch dạng <module>.<tên>'),
  slot: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/, 'lượt cron dạng YYYY-MM-DDTHH:MM (giờ địa phương của lịch)').optional(),
  eventId: z.string().uuid().optional(),
  reason: z.string().max(200).optional(),
});
const ONE_OF = CancelInput.refine((i) => (i.slot === undefined) !== (i.eventId === undefined), 'chọn đúng một trong slot hoặc eventId');

/**
 * Action `core.jobs.cancel` (`POST /api/v1/jobs/:id/cancel`) cancelling ONE pending run (0 attempts) of a job or schedule in this tenant, by cron `slot` or `eventId`.
 * Anything else is an error with a code and a remedy (never a silent false).
 * @bizcity-role RNT GRD
 */
export const jobsCancelAction = defineAction({
  id: 'core.jobs.cancel', title: 'Việc nền: huỷ một lượt chưa chạy', permission: 'settings:write', effect: 'write', idempotency: 'required', sideEffects: ['settings'],
  // [2026-12-29 11:31 AM Johnny Chu - Chu Hoàng Anh] OB-L4 #1169 — no .refine on the input: mountActions omits the path param `id` from the body schema, and zod 4
  //   refuses .omit() on a refined object, so createServer could not mount JOBS_ACTIONS. The same rule runs first in the handler (ONE_OF: same ZodError ⇒ 400 VALIDATION_ERROR).
  input: CancelInput,
  output: z.object({ id: z.string(), eventId: z.string(), cancelled: z.literal(true) }),
  expose: { http: { method: 'POST', path: '/api/v1/jobs/:id/cancel' }, mcp: false, ai: 'deny' },
  evidence: { objectType: 'job', objectId: (i) => i.id },
  async handler(ctx, i) {
    ONE_OF.parse(i); // [2026-12-29 11:31 AM Johnny Chu - Chu Hoàng Anh] OB-L4 #1169 — exactly one of slot / eventId (was the input's .refine)
    const d = jobDefOf(i.id);
    if (!d) throw Errors.notFound(`việc / lịch "${i.id}" — xem mã trong core.jobs.list`);
    const r = await cancelPendingRun(ctx.data.tx as Db, { tenantId: ctx.tenant.id, id: i.id, ...(i.slot ? { slot: i.slot } : { eventId: i.eventId! }), reason: i.reason ?? `huỷ bởi ${ctx.actor.id}` });
    if (r.ok) return { id: i.id, eventId: r.eventId, cancelled: true as const };
    if (r.code === 'JOB_RUN_NOT_FOUND') throw Errors.notFound(`lượt ${i.slot ?? i.eventId} của "${i.id}" trong đơn vị này — lượt cron chỉ có sau khi đến hạn; kiểm tra slot (giờ địa phương của lịch) hoặc eventId`);
    throw Errors.conflict(`Lượt ${i.slot ?? i.eventId} của "${i.id}" không còn chờ (${r.status}, ${r.attempts} lần thử) — chỉ huỷ được lượt chưa chạy`, {
      reason: 'JOB_RUN_NOT_PENDING', status: r.status, attempts: r.attempts,
      remedy: r.status === 'pending' ? 'Lượt đang thử lại: chờ hết lượt thử hoặc để dead rồi xử lý ở core.jobs.list' : 'Lượt đã chạy xong / bị bỏ qua / dead: không cần huỷ; dùng phát lại (core.events.replay) nếu muốn chạy lại',
    });
  },
});

/**
 * List of background-job actions to register: `core.jobs.list`, `core.jobs.run` and `core.jobs.cancel`.
 * @bizcity-role RNT
 */
export const JOBS_ACTIONS: readonly AnyActionDef[] = [jobsListAction, jobsRunAction, jobsCancelAction] as AnyActionDef[];
