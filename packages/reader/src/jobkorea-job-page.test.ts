import { describe, expect, it } from 'vitest';
import { isJobKoreaJobUrl, readJobKoreaJob } from './jobkorea-job-page.ts';
import { ReaderFailure } from './original-page.ts';

function makeJobKoreaHtml(detailHtml: string, ldJson?: Record<string, unknown>): string {
  const ldScript = ldJson
    ? `<script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', ...ldJson })}</script>`
    : '';
  const flight = `<script>self.__next_f.push([1,${JSON.stringify(detailHtml + '\n')}])</script>`;
  return `<html><head>${ldScript}</head><body>${flight}</body></html>`;
}

describe('isJobKoreaJobUrl', () => {
  it('잡코리아 공고 상세 주소만 참이다', () => {
    expect(isJobKoreaJobUrl('https://www.jobkorea.co.kr/Recruit/GI_Read/50612612')).toBe(true);
    expect(isJobKoreaJobUrl('https://www.jobkorea.co.kr/Search/?stext=backend')).toBe(false);
    expect(isJobKoreaJobUrl('https://example.org/Recruit/GI_Read/1')).toBe(false);
  });
});

describe('readJobKoreaJob', () => {
  it('__next_f의 HTML 본문과 ld+json 메타데이터를 함께 추출한다', async () => {
    const html = makeJobKoreaHtml(
      '<div id="wrap"><h2>주요 업무</h2><p>백엔드 API 개발 및 운영</p></div>',
      { title: '백엔드 개발자', hiringOrganization: { name: '예시회사' }, validThrough: '2027-01-29T23:59' },
    );
    const view = await readJobKoreaJob(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read/50612612');
    expect(view).toMatchObject({ title: '백엔드 개발자', siteName: '잡코리아', byline: '예시회사', deadline: '2027-01-29' });
    expect(view.markdown).toContain('마감 2027-01-29');
    expect(view.markdown).toContain('백엔드 API 개발 및 운영');
  });

  it('이미지 전용 공고는 OCR 없이 이미지 링크와 ld+json 요약을 남긴다', async () => {
    const html = makeJobKoreaHtml(
      '<div id="wrap"><img src="https://file1.jobkorea.co.kr/Mng/2026/12/sample.png" alt="채용 포스터"></div>',
      { title: '이미지 공고', description: '포스터형 채용 공고입니다.' },
    );
    const view = await readJobKoreaJob(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read/50624264');
    expect(view.markdown).toContain('https://file1.jobkorea.co.kr/Mng/2026/12/sample.png');
  });

  it('htmlContent RSC T 레코드 뒤에 줄바꿈 없이 다음 레코드가 이어져도 본문만 바이트 길이로 추출한다', async () => {
    const detailHtml = '<div id="wrap"><h2>모집 부문</h2><p>백엔드 개발자</p></div>';
    const byteLen = Buffer.byteLength(detailHtml, 'utf8').toString(16);
    const payload = `5b:T${byteLen},${detailHtml}4e:[false,["$","div",null,{"htmlContent":"$5b"}]]\n`;
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: '백엔드', validThrough: '2027-01-04T23:59' })}</script></head><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
    const view = await readJobKoreaJob(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read/50620320');
    expect(view.markdown).toContain('백엔드 개발자');
    expect(view.markdown).not.toContain('4e:');
    expect(view.markdown).not.toContain('htmlContent');
  });

  it('본문과 메타데이터가 모두 없으면 empty 실패를 던진다', async () => {
    await expect(readJobKoreaJob('<html></html>', 'https://www.jobkorea.co.kr/Recruit/GI_Read/1')).rejects.toThrow(ReaderFailure);
  });
});
