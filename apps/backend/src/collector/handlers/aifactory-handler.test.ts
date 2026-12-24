/** AI Factory 목록은 한 대회의 JSON이 여러 스크립트에 걸쳐 있고 행사 종료일과 접수 마감일이 다르다. */
import { expect, it, vi } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { aifactoryHandler, parseAifactoryPage } from './aifactory-handler.ts';

function chunk(text: string) {
  return `<script>self.__next_f.push([1,${JSON.stringify(text)}])</script>`;
}

it('분할된 RSC에서 대회 카드만 읽고 한국 날짜로 접수 기간을 남긴다', async () => {
  const task = {
    id: '9332', name: '[Track 1] AI Co-Scientist Challenge Korea 2027', page: { name: '과학기술정보통신부' },
    totalReward: '1,200만원', participationStartDate: '2026-11-30T15:00:00.000Z', participationDeadline: '2027-01-07T09:00:00.000Z',
    startDate: '2026-12-11T04:00:00.000Z', endDate: '2027-02-22T09:00:00.000Z',
  };
  const row = 'a:' + JSON.stringify([{ task, renewalHref: '/competitions/9332', children: { task: '$23' } }]);
  const httpClient = vi.fn().mockResolvedValue(chunk('23:' + JSON.stringify(task) + '\n' + row.slice(0, 51)) + chunk(row.slice(51)));
  const drafts = await aifactoryHandler.fetchEntries({}, { httpClient: httpClient as unknown as HttpClient });
  expect(httpClient).toHaveBeenCalledWith('https://aifactory.space/ko/competition', { responseType: 'text' });
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({
    externalId: '9332', title: task.name, author: task.page.name, url: 'https://aifactory.space/ko/competitions/9332', raw: task,
    extra: { startDate: '2026-12-01', deadline: '2027-01-07', eventEndDate: '2027-02-22', prize: '1,200만원' },
  });
  expect(drafts[0].publishedAt).toBeUndefined();
});

it('과거 대회의 잘못된 날짜가 정상 대회 수집을 막지 않고 RSC 문자열을 구분한다', () => {
  const rows = [
    { id: '1', participationStartDate: '$undefined', startDate: '미정', endDate: '2027-02-29T12:00:00Z', totalReward: '$undefined' },
    { id: '2', participationStartDate: '$D2026-11-30T15:00:00.000Z', participationDeadline: '$undefined', totalReward: '$$6,000' },
    { id: '3', participationStartDate: '2026-12-01T03:00:00Z', participationDeadline: '2027-01-11T99:00:00Z' },
  ].map(task => ({ task: { ...task, name: '대회 ' + task.id }, renewalHref: '/competitions/' + task.id }));
  const drafts = parseAifactoryPage(chunk('a:' + JSON.stringify(rows)));
  expect(drafts[0].extra).toMatchObject({ startDate: undefined, eventStartDate: undefined, eventEndDate: undefined, prize: undefined });
  expect(drafts[1].extra).toMatchObject({ startDate: '2026-12-01', deadline: undefined, prize: '$6,000' });
  expect(drafts[2].extra?.deadline).toBeUndefined();
});

it('목록 구조가 바뀌면 수집 실패로 남긴다', () => {
  expect(() => parseAifactoryPage('<html></html>')).toThrow('참가 접수');
});
