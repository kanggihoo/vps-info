/** AI Factory 경진대회 목록의 Next.js RSC에서 대회와 참가 신청 일정을 구분해 읽는다. */
import * as cheerio from 'cheerio';
import { isCalendarDay } from '../../shared/calendar-day.ts';
import type { EntryDraft } from '../../shared/entry-draft.ts';
import { defineHandler } from './define-handler.ts';
import { toKoreanDateString } from './job-posting.ts';
import { readNextPayload } from './next-payload.ts';

type Competition = {
  id: string;
  name: string;
  page?: { name: string };
  totalReward?: string | null;
  participationStartDate?: string | null;
  participationDeadline?: string | null;
  startDate: string;
  endDate: string;
};

function koreanDay(instant?: string | null) {
  if (typeof instant !== 'string') return undefined;
  const iso = instant.replace(/^\$D/, '');
  if (!isCalendarDay(iso.slice(0, 10))) return undefined;
  const date = new Date(iso);
  return Number.isFinite(date.getTime()) ? toKoreanDateString(date) : undefined;
}

/** 대회 카드에 포함된 task만 사용한다. 자식 컴포넌트에 전달되는 같은 대회의 참조는 제외한다. */
export function parseAifactoryPage(html: string): EntryDraft[] {
  const payload = readNextPayload(cheerio.load(html));
  const drafts: EntryDraft[] = [];
  for (const line of payload.split('\n')) {
    if (!line.includes('"renewalHref":"/competitions/')) continue;
    JSON.parse(line.slice(line.indexOf(':') + 1), (_key, value) => {
      const task: Competition | undefined = value?.task;
      if (!task?.id || !task.name || value.renewalHref !== '/competitions/' + task.id) return value;
      drafts.push({
        externalId: String(task.id),
        url: `https://aifactory.space/ko/competitions/${task.id}`,
        title: task.name.trim(),
        author: task.page?.name,
        extra: {
          startDate: koreanDay(task.participationStartDate),
          deadline: koreanDay(task.participationDeadline),
          eventStartDate: koreanDay(task.startDate),
          eventEndDate: koreanDay(task.endDate),
          prize: task.totalReward === '$undefined' ? undefined : task.totalReward?.replace(/^\$\$/, '$'),
        },
        raw: task,
      });
      return value;
    });
  }
  if (!drafts.some(draft => draft.extra?.startDate)) throw new Error('AI Factory 참가 접수 일정을 찾을 수 없습니다');
  return drafts;
}

/** 종료 직후의 대회도 포함한 최신순 목록을 읽는다. */
export const aifactoryHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    return parseAifactoryPage(await httpClient('https://aifactory.space/ko/competition', { responseType: 'text' }));
  },
});
