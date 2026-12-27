/** 이벤트, 가장 가까운 기한, 1시간 복구 확인을 한 개의 타이머와 단일 실행으로 묶는다. */
import { logger } from '../shared/logger.ts';
import { notificationEvents } from './outbox.ts';
import { deliverNext, nextDeliveryTime } from './delivery.ts';
import { sendToNtfy } from './ntfy.ts';

const safetyInterval = 3_600_000;

/** 실행 중 들어온 신호는 현재 작업 뒤 한 번 더 확인한다. 종료 시 진행 중인 HTTP 한 건은 기다린다. */
export function startNotificationWorker(
  deliver: () => Promise<boolean>, nextTime: () => Promise<Date | undefined> = nextDeliveryTime,
) {
  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | undefined;
  let signalled = false;
  let stopped = false;
  async function drain() {
    let delay = safetyInterval;
    try {
      do {
        signalled = false;
        while (!stopped && await deliver()) {
          // 다음 한 건을 선점하기 전에 종료 요청을 다시 확인한다.
        }
        const next = await nextTime();
        delay = next ? Math.min(safetyInterval, Math.max(100, next.getTime() - Date.now())) : safetyInterval;
      } while (!stopped && signalled);
    } catch {
      logger.error({ event: 'notification.worker', outcome: 'failed' }, '알림 대기열 처리 실패');
      delay = 30_000;
    } finally {
      running = undefined;
      if (!stopped) timer = setTimeout(wake, signalled ? 0 : delay);
    }
  }
  function wake() {
    if (stopped) return;
    clearTimeout(timer);
    if (running) signalled = true;
    else running = drain();
  }
  notificationEvents.on('ready', wake);
  wake();
  return async () => {
    stopped = true;
    notificationEvents.off('ready', wake);
    clearTimeout(timer);
    await running;
  };
}

/** 읽기 전용 app과 토큰 없는 로컬 수집기는 실제 발송을 시작하지 않는다. */
export function startPublisher(token = process.env.NTFY_COLLECTOR_TOKEN?.trim()) {
  if (!token) return;
  return startNotificationWorker(() => deliverNext((message) => sendToNtfy(message, token)));
}
