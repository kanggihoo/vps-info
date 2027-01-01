import { expect, it } from 'vitest';
import { saraminDetailUrl } from './saramin-job-page.ts';

it('사람인 공고 릴레이 주소를 상세요강 iframe 주소로 바꾼다', () => {
  expect(saraminDetailUrl('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55978838'))
    .toBe('https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=55978838&rec_seq=0');
  expect(saraminDetailUrl('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55978838&rec_seq=2#seq=2'))
    .toBe('https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=55978838&rec_seq=0');
});

it('유효한 rec_idx가 없거나 다른 주소면 변환하지 않는다', () => {
  expect(saraminDetailUrl('https://www.saramin.co.kr/zf_user/jobs/relay/view')).toBeUndefined();
  expect(saraminDetailUrl('https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=abc')).toBeUndefined();
  expect(saraminDetailUrl('https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=55978838&rec_seq=0')).toBeUndefined();
  expect(saraminDetailUrl('https://example.org/zf_user/jobs/relay/view?rec_idx=55978838')).toBeUndefined();
});
