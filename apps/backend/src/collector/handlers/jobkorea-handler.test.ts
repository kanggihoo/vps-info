import { expect, it } from 'vitest';
import { JOBKOREA_DEV_DUTY_CODES, jobkoreaHandler, parseJobKoreaSearchPage } from './jobkorea-handler.ts';

function makeSearchHtml(items: unknown[]): string {
  const payload = `1a:["$","div",null,{"data":${JSON.stringify({ content: items })}}]\n`;
  return `<html><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
}

it('AI·개발·데이터(10031) 중 지정된 9개 직무만 제외하고 17개를 포함한다', () => {
  expect(JOBKOREA_DEV_DUTY_CODES).toHaveLength(17);
  for (const excluded of ['1000240', '1000241', '1000243', '1000246', '1000417', '1000419', '1000420', '1000421', '1000422']) {
    expect(JOBKOREA_DEV_DUTY_CODES).not.toContain(excluded);
  }
  expect(JOBKOREA_DEV_DUTY_CODES).toContain('1000229');
  expect(JOBKOREA_DEV_DUTY_CODES).toContain('1000423');
});

it('__next_f payload의 공고 JSON을 EntryDraft로 변환하고 2070년 마감은 상시 채용으로 처리한다', () => {
  const html = makeSearchHtml([
    {
      id: '50624264',
      legacyJobNo: '52173675',
      title: '2026년도 제4차 직원 채용 공고',
      companyName: '(재)이노베이션아카데미',
      createdAt: '2026-12-31T10:00:00+09:00',
      careerType: '3',
      applicationPeriod: { end: '2027-01-13T23:00:00+09:00' },
      jobClassificationOrIndustry: ',백엔드개발자,소프트웨어개발자,',
      _internal_keywordList: ['Python', '백엔드개발자'],
    },
    {
      id: '50627699',
      legacyJobNo: '52176379',
      title: '상시 개발자 채용',
      postingCompanyName: '예시회사',
      careerType: '1',
      applicationPeriod: { end: '2070-01-01T00:00:00+09:00' },
    },
  ]);

  const drafts = parseJobKoreaSearchPage(html);
  expect(drafts).toHaveLength(2);
  expect(drafts[0]).toMatchObject({
    url: 'https://www.jobkorea.co.kr/Recruit/GI_Read/50624264',
    title: '2026년도 제4차 직원 채용 공고',
    externalId: '50624264',
    author: '(재)이노베이션아카데미',
    extra: {
      career: '신입·경력',
      deadline: '2027-01-13',
      tags: ['백엔드개발자', '소프트웨어개발자', 'Python'],
    },
  });
  expect(drafts[1]?.extra).toMatchObject({ career: '신입', alwaysOpen: true });
});

it('국비지원·훈련생 모집 홍보 제목은 제외하고 에듀테크 실제 개발자 공고는 유지한다', () => {
  const html = makeSearchHtml([
    { id: '1', legacyJobNo: '1', title: '[국비지원]취업유망(무역/물류/ERP/AI)', companyName: '양정인력개발센터' },
    { id: '2', legacyJobNo: '2', title: '[국비교육] Python 백엔드 과정', companyName: '한국ICT인재개발원' },
    { id: '3', legacyJobNo: '3', title: 'AI 팀 국비무료 부트캠프 훈련생 모집', companyName: '예시학원' },
    { id: '4', legacyJobNo: '4', title: '[아라온스쿨] AI 팀 2명 모집 (AI 개발자 1명)', companyName: '㈜인투에듀', jobClassificationOrIndustry: '학원·어학원·교육원,AI서비스개발자' },
  ]);
  const drafts = parseJobKoreaSearchPage(html);
  expect(drafts.map((item) => item.externalId)).toEqual(['4']);
});

it('fetchEntries는 AI·개발·데이터 직무 코드와 신입 최신순으로 검색 페이지를 요청하고 publishedSince 이전에서 멈춘다', async () => {
  const calls: Array<{ url: string; options: unknown }> = [];
  const pages = [
    makeSearchHtml([
      { id: '1', legacyJobNo: '1', title: '최신 공고', createdAt: '2027-01-01T10:00:00+09:00' },
      { id: '2', legacyJobNo: '2', title: '기준일 공고', createdAt: '2026-12-30T10:00:00+09:00' },
    ]),
    makeSearchHtml([
      { id: '2', legacyJobNo: '2', title: '중복 공고', createdAt: '2026-12-30T10:00:00+09:00' },
      { id: '3', legacyJobNo: '3', title: '오래된 공고', createdAt: '2026-12-20T10:00:00+09:00' },
    ]),
    makeSearchHtml([
      { id: '4', legacyJobNo: '4', title: '불리면 안 됨', createdAt: '2026-12-10T10:00:00+09:00' },
    ]),
  ];
  const httpClient = async (url: string, options?: unknown) => {
    calls.push({ url, options });
    return pages[calls.length - 1] ?? makeSearchHtml([]);
  };
  const drafts = await jobkoreaHandler.fetchEntries({ maxPages: 3, publishedSince: '2026-12-25' }, { httpClient } as never);
  expect(drafts.map((item) => item.externalId)).toEqual(['1', '2']);
  expect(calls).toHaveLength(2);
  expect(calls[0]).toEqual({
    url: 'https://www.jobkorea.co.kr/Search/',
    options: {
      query: {
        careerType: 1,
        tabType: 'recruit',
        Ord: 'RegDtDesc',
        duty: JOBKOREA_DEV_DUTY_CODES.join(','),
        Page_No: 1,
      },
      responseType: 'text',
    },
  });
});
