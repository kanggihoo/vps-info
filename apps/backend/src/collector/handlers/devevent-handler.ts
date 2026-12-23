/** Dev Event의 해커톤·공모전 전용 페이지 한 번으로 예정·진행 중 및 최근 종료 행사를 읽는다. */
import * as cheerio from 'cheerio';
import type { EntryDraft } from '../../shared/entry-draft.ts';
import { defineHandler } from './define-handler.ts';

type DevEvent = {
  id: number;
  title: string;
  organizer?: string;
  create_date_time: string;
  event_time_type: string;
  use_start_date_time_yn: string;
  use_end_date_time_yn: string;
  start_date_time?: string;
  end_date_time?: string;
  tags?: { tag_name: string }[];
};

/** 한국 현지 시각으로 내려오는 등록일과 접수 기간을 구분한다. DATE는 행사 일정만 주어진 경우다. */
export function parseDevEventPage(html: string): EntryDraft[] {
  const data = cheerio.load(html)('script#__NEXT_DATA__').text();
  const { upcoming, ended } = JSON.parse(data).props.pageProps as {
    upcoming: DevEvent[];
    ended: { data: { events: DevEvent[] } };
  };
  return [...upcoming, ...ended.data.events].filter(event => event.id && event.title).map(event => {
    const publishedAt = new Date(event.create_date_time + '+09:00');
    if (!Number.isFinite(publishedAt.getTime())) throw new Error('Dev Event 등록일을 읽을 수 없습니다');
    const start = event.use_start_date_time_yn === 'Y' ? event.start_date_time?.slice(0, 10) : undefined;
    const end = event.use_end_date_time_yn === 'Y' ? event.end_date_time?.slice(0, 10) : undefined;
    return {
      externalId: String(event.id),
      url: `https://devevent.app/event/detail/${event.id}`,
      title: event.title.trim(),
      author: event.organizer,
      publishedAt,
      extra: {
        tags: event.tags?.map(tag => tag.tag_name),
        ...(event.event_time_type === 'RECRUIT' ? { startDate: start, deadline: end } : { eventStartDate: start, eventEndDate: end }),
      },
      raw: event,
    };
  });
}

/** 빌드 때마다 주소가 바뀌는 Next.js 데이터 경로 대신 고정된 페이지를 요청한다. */
export const deveventHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    return parseDevEventPage(await httpClient('https://devevent.app/topics/hackathon', { responseType: 'text' }));
  },
});
