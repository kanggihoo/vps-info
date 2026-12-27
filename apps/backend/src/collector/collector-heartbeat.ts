/** 수집기의 생존 응답을 수집 실행과 독립적으로 기록한다(ADR-0017). */
import { eq } from 'drizzle-orm';
import { database } from '../db/database-client.ts';
import { collectorHeartbeat } from '../db/schema.ts';
import { notificationEvents } from '../notifications/outbox.ts';
import { observeQueue } from '../notifications/delivery.ts';
import { logger } from '../shared/logger.ts';

/** 시작 즉시 및 30초마다 응답을 남긴다. 반환된 함수는 타이머를 정리하고 정상 종료를 기록한다. */
export async function startCollectorHeartbeat(): Promise<() => Promise<void>> {
  let pending = Promise.resolve();
  let revision: number | undefined;
  let monitor = true;
  const record = () => {
    pending = pending.then(async () => {
      const lastSeenAt = new Date();
      const [heartbeat] = await database.insert(collectorHeartbeat).values({ id: 'main', lastSeenAt, stoppedAt: null })
        .onConflictDoUpdate({ target: collectorHeartbeat.id, set: { lastSeenAt, stoppedAt: null } })
        .returning({ revision: collectorHeartbeat.notificationRevision });
      if (heartbeat.revision !== revision) {
        revision = heartbeat.revision;
        notificationEvents.emit('ready');
        monitor = true;
      }
      if (monitor) monitor = await observeQueue();
    }).catch((error: unknown) => logger.error({ err: error }, '수집기 응답 기록 실패'));
    return pending;
  };
  await record();
  const timer = setInterval(() => { void record(); }, 30_000);
  return async () => {
    clearInterval(timer);
    await pending;
    await database.update(collectorHeartbeat).set({ stoppedAt: new Date() }).where(eq(collectorHeartbeat.id, 'main'));
  };
}
