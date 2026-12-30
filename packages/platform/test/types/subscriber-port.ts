// [2026-12-28 11:51 PM Johnny Chu - Chu Hoàng Anh] OB-L3 — CER: ctx.port thêm vào, không phá (phương án a) — test KIỂU: dựng SubscriberContext THIẾU port vẫn biên dịch (không phá ai dựng ngữ cảnh giả);
//   subscriberPort / ctx.port trả đúng kiểu cổng; sai tham số ⇒ lỗi biên dịch.
import { defineSubscriber, subscriberPort, type SubscriberContext } from '@bizcity/platform/core/events';
import { definePort } from '@bizcity/platform/core/ports';
import type { Db } from '@bizcity/platform/db/client';

interface IntakePort { submit(subject: string): Promise<number> }
const INTAKE = definePort<IntakePort>('accounting.intake');

export const fake: SubscriberContext = {
  tx: {} as Db, tenantId: '1',
  emit: async () => null, module: async (fn) => fn({} as Db), settings: { get: async () => undefined as never }, notify: { send: async () => null },
};

export const sub = defineSubscriber({
  id: 'thu.gui-so', module: 'thu', on: ['thu.order.placed'],
  async handle(ctx) {
    const n: number = await subscriberPort(ctx, INTAKE).submit('x');
    // @ts-expect-error tham số phải là string
    await subscriberPort(ctx, INTAKE).submit(1);
    // @ts-expect-error cổng không có hàm này
    subscriberPort(ctx, INTAKE).nope();
    void n;
  },
});
