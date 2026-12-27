/** Feed 정책은 DB나 HTTP를 호출하지 않고 이번 목록의 변경을 발송 명령으로 바꾼다(ADR-0026). */
import type { PlannedEntry } from '../shared/fetch-result-plan.ts';

/** 새 Entry이거나 같은 ID의 정책 관련 필드가 바뀐 Entry다. */
export type NotificationEntry = PlannedEntry & { id: number; previous: Record<string, unknown> | null };
/** key는 Feed 안에서 대상과 용도를 구분한다. 예약을 바꿀 때도 유지한다. */
export type NotificationCommand =
  | { key: string; action: 'cancel' }
  | ({ key: string; entryId: number; url: string; title: string; message: string; priority: number; expiresAt: Date }
    & ({ action: 'publish'; scheduledAt?: never } | { action: 'schedule'; scheduledAt: Date }));
/** 알림을 지정한 Feed에서만 평가한다. */
export type NotificationPolicy = {
  topic: string;
  plan: (changes: NotificationEntry[], now: Date, initial: boolean) => NotificationCommand[];
};
