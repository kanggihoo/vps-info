/** Codex Resets 공지와 자체 리마인더를 구분한다. 개인 계정의 적용 여부는 추정하지 않는다. */
import { type NotificationCommand, type NotificationPolicy, getRequestDeadline } from './policy.ts';

const hour = 3_600_000;
const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
const korea = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

/** API의 절대 UTC 시각만 받는다. 상대 표현과 존재하지 않는 날짜는 예약하지 않는다. */
export function parseResetTime(timing: unknown): Date | undefined {
  if (typeof timing !== 'string') return;
  const match = /^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4}), (\d{2}):(\d{2}) UTC$/.exec(timing);
  if (!match) return;
  const [, day, month, year, hours, minutes] = match;
  const index = monthNames.indexOf(month);
  if (index < 0 || +hours > 23 || +minutes > 59) return;
  const date = new Date(Date.UTC(+year, index, +day, +hours, +minutes));
  if (date.getUTCDate() === +day && date.getUTCMonth() === index) return date;
}

/** 목록과 알림 제목에 공통으로 쓰는 분류. */
export function resetTitle(kind: string, state: string) {
  if (kind === 'banked') return state === 'available' ? 'Codex 초기화권 지급 공지' : 'Codex 초기화권 소식';
  if (state === 'announced') return 'Codex 한도 초기화 예고';
  if (state === 'completed') return 'Codex 한도 초기화 완료 공지';
  if (state === 'rollout') return 'Codex 한도 초기화 진행';
  return 'Codex 한도 관련 소식';
}

/** 과거 공지의 뒤늦은 추가, 불확실한 신호, 진행 중인 배포는 보관만 한다. */
export const codexResetPolicy: NotificationPolicy = {
  topic: 'vps-codex-reset',
  plan(changes, now, initial) {
    const commands: NotificationCommand[] = [];
    for (const item of changes) {
      const { kind, state, timingText, relatedPostIds } = item.extra ?? {};
      if (initial && !item.extra?.active) continue;
      const published = item.publishedAt?.getTime();
      if (!published || published > now.getTime() + 300_000) continue;
      const id = item.dedupKey;
      const reminder = id + ':reminder';
      const until = parseResetTime(timingText);
      const announcement = kind === 'regular' && state === 'announced';
      const completed = kind === 'regular' && state === 'completed';
      const banked = kind === 'banked' && state === 'available';
      const scheduledAt = announcement && until ? new Date(until.getTime() - hour) : null;
      const canSchedule = scheduledAt && now < getRequestDeadline('schedule', scheduledAt);
      if (item.previous?.state === 'announced' && !canSchedule) {
        commands.push({ key: reminder, action: 'cancel' });
      }
      if (item.previous?.state === 'announced' && !announcement) {
        commands.push({ key: id + ':announced', action: 'cancel' });
      }
      if (!announcement && !completed && !banked) continue;
      // 한 게시물이 이전 회차 완료와 다음 회차 예고를 겸한다. 시간 근접성만으로 다른 예약을 지우지 않는다.
      if ((completed || announcement) && Array.isArray(relatedPostIds)) {
        for (const related of relatedPostIds) {
          if (typeof related === 'string' && /^\d+$/.test(related)) {
            commands.push({ key: 'ext:' + related + ':reminder', action: 'cancel' },
              { key: 'ext:' + related + ':announced', action: 'cancel' });
          }
        }
      }
      const expiresAt = announcement && until ? until : new Date(published + 24 * hour);
      if (expiresAt <= now) continue;
      const schedule = announcement && until ? korea.format(until) + ' KST까지 초기화 예정' : undefined;
      const message = schedule ?? (banked ? 'Usage에서 지급 여부와 사용 기한을 확인하세요.' :
        completed ? '완료 공지가 올라왔습니다. Usage에서 내 한도를 확인하세요.' : '시각 미확정 · 원문을 확인하세요.');
      const base = { entryId: item.id, url: item.url, priority: completed ? 3 : 4 };
      // 상태 API의 활성 표시만 바뀌었을 때 기존 공지를 다시 발송하지 않는다.
      const changed = item.previous?.state !== state || item.previous.kind !== kind;
      const rescheduled = announcement && item.previous?.timingText !== timingText;
      if (!initial && (changed || rescheduled)) {
        commands.push({ ...base, key: id + ':' + state, action: 'publish',
          title: resetTitle(kind, state), message, expiresAt });
      }
      if (!canSchedule || (!changed && !rescheduled && !item.extra?.active)) continue;
      commands.push({ ...base, key: reminder, action: 'schedule', title: 'Codex 초기화 예정 시각 1시간 전',
        message, scheduledAt, expiresAt: scheduledAt });
    }
    return commands;
  },
};
