/** Dev Event 목록의 등록일, 최근 종료 행사와 접수일이 없는 행사를 검증한다. */
import { expect, it, vi } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { deveventHandler, parseDevEventPage } from './devevent-handler.ts';

const event = {
  id: 3664, title: '월간 해커톤: HUMAN IN THE LOOP', organizer: '데이콘(DACON)',
  create_date_time: '2026-12-02T13:38', event_time_type: 'RECRUIT',
  start_date_time: '2026-12-02T10:00', end_date_time: '2027-01-04T10:00',
  use_start_date_time_yn: 'Y', use_end_date_time_yn: 'Y', tags: [{ tag_name: '대회' }, { tag_name: 'AI' }],
};

function page(upcoming: unknown[], events: unknown[] = []) {
  const props = { pageProps: { upcoming, ended: { data: { events } } } };
  return `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props })}</script>`;
}

it('전용 목록에서 등록 시각과 접수 기간을 구분하고 최근 종료 대회도 가져온다', async () => {
  const httpClient = vi.fn().mockResolvedValue(page([event, { ...event, title: '' }], [{ ...event, id: 3676 }]));
  const drafts = await deveventHandler.fetchEntries({}, { httpClient: httpClient as unknown as HttpClient });
  expect(httpClient).toHaveBeenCalledWith('https://devevent.app/topics/hackathon', { responseType: 'text' });
  expect(drafts.map(draft => draft.externalId)).toEqual(['3664', '3676']);
  expect(drafts[0]).toMatchObject({
    title: event.title, url: 'https://devevent.app/event/detail/3664', author: event.organizer,
    publishedAt: new Date('2026-12-02T04:38:00Z'), raw: event,
    extra: { startDate: '2026-12-02', deadline: '2027-01-04', tags: ['대회', 'AI'] },
  });
});

it('행사 종료일이나 숨긴 날짜를 접수 마감으로 쓰지 않는다', () => {
  const drafts = parseDevEventPage(page([{ ...event, event_time_type: 'DATE' }, { ...event, use_end_date_time_yn: 'N' }]));
  expect(drafts[0].extra).toMatchObject({ eventStartDate: '2026-12-02', eventEndDate: '2027-01-04' });
  expect(drafts[0].extra?.deadline).toBeUndefined();
  expect(drafts[1].extra?.deadline).toBeUndefined();
  expect(() => parseDevEventPage(page([{ ...event, create_date_time: '' }]))).toThrow('등록일');
});
