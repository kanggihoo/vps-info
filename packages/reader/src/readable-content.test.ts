/** Reader와 자동 수집기가 함께 사용하는 원문 추출 정책을 검증한다(ADR-0023). */
import { expect, it } from 'vitest';
import { readOriginal } from './readable-content.ts';

const url = 'https://example.org/post';
const embedded = 'data:image/png;base64,' + 'A'.repeat(250000);
const read = (article: string) => readOriginal(url, async () => ({
  finalUrl: url, status: 200, contentType: 'text/html',
  html: '<html><head><title>기술 블로그</title></head><body><article>' + article + '</article></body></html>',
}));

it('본문에서 인라인 이미지 데이터만 빼고 설명과 외부 이미지 URL을 남긴다', async () => {
  const text = '다음은 시스템의 구성과 데이터 처리 과정입니다. ';
  const view = await read(`<p>${text.repeat(15)}</p><img alt="구성도" src="${embedded}">
    <img alt="원본" src="https://example.org/diagram.png"><p>결론</p>`);
  expect(view.markdown).not.toContain('data:image/');
  expect(view.markdown).toContain('구성도');
  expect(view.markdown).toContain('https://example.org/diagram.png');
  expect(view.markdown).toContain('결론');
});

it('이미지 데이터만 있던 원문은 저장 가능한 본문으로 판정하지 않는다', async () => {
  await expect(read(`<img src="${embedded}">`)).rejects.toMatchObject({ reason: 'empty' });
});

it('HTTP 200인 차단 안내도 본문으로 취급하지 않는다', async () => {
  await expect(read('<p>example.org</p><p>Verify you are human</p>')).rejects.toMatchObject({ reason: 'empty' });
});

it('Claude 변경 로그 상세 페이지에서는 이전 업데이트 목록을 제외하고 해당 글만 읽는다', async () => {
  const changelogUrl = 'https://claude.com/ko/changelog/sample-update';
  const view = await readOriginal(changelogUrl, async () => ({
    finalUrl: changelogUrl,
    status: 200,
    contentType: 'text/html',
    html: `<main><h1>샘플 변경</h1><article><p>이 글의 실제 본문입니다.</p></article>
      <section><article data-post=""><h2>다른 변경 로그</h2><p>섞이면 안 되는 이전 글</p></article></section></main>`,
  }));

  expect(view.title).toBe('샘플 변경');
  expect(view.markdown).toBe('이 글의 실제 본문입니다.');
});

it('사람인 공고 상세 페이지에서는 view-detail iframe 주소를 요청해 본문을 뽑는다', async () => {
  const saraminUrl = 'https://www.saramin.co.kr/zf_user/jobs/relay/view?rec_idx=55978838#seq=0';
  const requested: string[] = [];
  const view = await readOriginal(saraminUrl, async (targetUrl) => {
    requested.push(targetUrl);
    return {
      finalUrl: targetUrl,
      status: 200,
      contentType: 'text/html',
      html: '<html><head><title>채용공고 상세</title></head><body><article><h2>주요업무</h2><p>백엔드 API 개발</p><h2>우대사항</h2><p>LLM API 활용 경험</p></article></body></html>',
    };
  });

  expect(requested).toEqual(['https://www.saramin.co.kr/zf_user/jobs/relay/view-detail?rec_idx=55978838&rec_seq=0']);
  expect(view.title).toBe('채용공고 상세');
  expect(view.markdown).toContain('백엔드 API 개발');
  expect(view.markdown).toContain('LLM API 활용 경험');
});
