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

  it('신규 구조화 템플릿(DESCRIPTION S3 HTML)을 가져와 포지션별 업무·자격·우대를 Markdown으로 추출한다', async () => {
    const s3Url = 'https://job-hub-files-prd-f1720431.s3.ap-northeast-2.amazonaws.com/jobhub-descriptions/0SPJ_DESCRIPTION.html?sig=1';
    const urlByteLen = Buffer.byteLength(s3Url, 'utf8').toString(16);
    const payload = `3e:T${urlByteLen},${s3Url}{"descriptions":[{"descriptionType":"DESCRIPTION","url":"$3e"}]}\n`;
    const html = `<html><head><script type="application/ld+json">${JSON.stringify({ '@type': 'JobPosting', title: 'AI 개발자', description: '폴백 요약', validThrough: '2027-02-28T23:59' })}</script></head><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
    const s3Html = `<html><body><div class="tempate-detailed-summary-root"><div class="description-wrap"><div class="ck-content"><p>회사 소개 문단</p></div></div><div class="detailed-summary-content"><p class="heading">포지션 및 자격요건</p><div class="recruitment"><table><tbody><tr><td class="header">AI 응용 소프트웨어 개발자</td><td><div class="recruitment-item"><p class="recruitment-item-header">담당 업무</p><div class="ck-content"><ul><li>LLM 플랫폼 개발</li><li>API 연동</li></ul></div></div><div class="recruitment-item"><p class="recruitment-item-header">우대 조건</p><div class="ck-content"><ol><li>Docker 경험</li></ol></div></div></td></tr></tbody></table></div></div></div></body></html>`;
    const fetchBytes = async (target: string) => {
      expect(target).toBe(s3Url);
      return new TextEncoder().encode(s3Html);
    };
    const view = await readJobKoreaJob(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read/50621335', fetchBytes);
    expect(view.markdown).toContain('회사 소개 문단');
    expect(view.markdown).toContain('## 포지션 및 자격요건');
    expect(view.markdown).toContain('### AI 응용 소프트웨어 개발자');
    expect(view.markdown).toContain('#### 담당 업무');
    expect(view.markdown).toContain('- LLM 플랫폼 개발');
    expect(view.markdown).toContain('1. Docker 경험');
    expect(view.markdown).not.toContain('폴백 요약');
  });

  it('OCR 타입 descriptions URL은 건너뛰고 줄바꿈 없이 이어진 htmlContent를 읽는다', async () => {
    const detailHtml = '<article><p>회사 소개</p></article>';
    const htmlLen = Buffer.byteLength(detailHtml, 'utf8').toString(16);
    const ocrUrl = 'https://job-hub-files-prd-f1720431.s3.ap-northeast-2.amazonaws.com/jobhub-descriptions/OCR.html';
    const ocrLen = Buffer.byteLength(ocrUrl, 'utf8').toString(16);
    const payload = `3e:T${ocrLen},${ocrUrl}abc1235f:T${htmlLen},${detailHtml}4e:[{"descriptions":[{"descriptionType":"OCR","url":"$3e"}],"htmlContent":"$5f"}]`;
    const html = `<html><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
    const fetchBytes = async () => { throw new Error('OCR URL은 호출하면 안 된다'); };
    const view = await readJobKoreaJob(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read/50620333', fetchBytes);
    expect(view.markdown).toBe('회사 소개');
  });

  it('case2(dev-template-v2-root) 테이블형 S3 HTML에서도 담당업무와 근무조건을 추출한다', async () => {
    const s3Url = 'https://job-hub-files-prd-f1720431.s3.ap-northeast-2.amazonaws.com/jobhub-descriptions/CASE2_DESCRIPTION.html';
    const urlByteLen = Buffer.byteLength(s3Url, 'utf8').toString(16);
    const payload = `3e:T${urlByteLen},${s3Url}{"descriptions":[{"descriptionType":"DESCRIPTION","url":"$3e"}]}`;
    const html = `<html><body><script>self.__next_f.push([1,${JSON.stringify(payload)}])</script></body></html>`;
    const s3Html = `<div class="tempate-detailed-summary-root case2"><div class="detailed-summary-contents"><div class="detailed-summary-content"><table class="content-table"><tbody><tr><td><p class="heading">모집분야</p></td></tr></tbody></table><div class="recruitment"><table><tbody><tr class="dev-custom-part"><td class="header">백엔드</td><td><div class="recruitment-item"><table class="content-table"><tbody><tr><td><p>담당업무</p><p>API 구축</p></td></tr></tbody></table></div></td></tr></tbody></table></div></div><div class="detailed-summary-content"><div class="content"><table class="content-table"><tbody><tr><td><p class="heading">근무조건</p><p>주 5일</p></td></tr></tbody></table></div></div></div></div>`;
    const view = await readJobKoreaJob(html, 'https://www.jobkorea.co.kr/Recruit/GI_Read/50619907', async () => new TextEncoder().encode(s3Html));
    expect(view.markdown).toContain('## 모집분야');
    expect(view.markdown).toContain('### 백엔드');
    expect(view.markdown).toContain('API 구축');
    expect(view.markdown).toContain('## 근무조건');
    expect(view.markdown).toContain('주 5일');
  });

  it('본문과 메타데이터가 모두 없으면 empty 실패를 던진다', async () => {
    await expect(readJobKoreaJob('<html></html>', 'https://www.jobkorea.co.kr/Recruit/GI_Read/1')).rejects.toThrow(ReaderFailure);
  });
});
