/** OpenAI 개발자 블로그의 공식 Markdown과 Reader의 공통 본문 검증을 함께 확인한다. */
import { expect, it, vi } from 'vitest';
import { readOriginal } from './readable-content.ts';

const url = 'https://developers.openai.com/ko-KR/blog/new-post';
const notice = '> For the complete documentation index, see [llms.txt](/llms.txt). Markdown versions are available.';
const response = (html: string, finalUrl = url + '.md') => ({
  html, finalUrl, status: 200, contentType: 'text/markdown; charset=utf-8',
});

it('한국어 공식 Markdown에서 코드와 섹션을 보존하고 링크·이미지 경로만 보완한다', async () => {
  const code = '```md\n[예시](/sample)\n```';
  const fetchPage = vi.fn(async () => response(`# 제목\n\n${notice}\n\n## 본문
[문서](/ko-KR/api#intro) ![그림](/img.png) [외부](https://example.org)
${code}
## 두 번째 사례
![설명](data:image/png;base64,AAAA)`));
  const view = await readOriginal(url, fetchPage);
  expect(fetchPage).toHaveBeenCalledExactlyOnceWith(url + '.md');
  expect(view).toEqual({
    title: '제목', siteName: 'OpenAI Developers', byline: null,
    markdown: `## 본문
[문서](https://developers.openai.com/ko-KR/api#intro) ![그림](https://developers.openai.com/img.png) [외부](https://example.org)
${code}
## 두 번째 사례
설명`,
  });
});

it('공식 Markdown 속 HTML 그림과 참조 링크의 경로를 원본 문법을 유지하며 보완한다', async () => {
  const example = '```html\n<img src="/example">\n```';
  const body = `<figure>
  <img
    src="/images/blog/cover.webp"
    alt="예시 src='/unchanged'" />
  <a href='/blog/post'>글</a>
  <a href="https://example.org/?return=/keep">외부</a>
  <video poster=/poster><source src="//cdn.example/video"></video>
</figure>

[링크](</docs?a=1&amp;b=2>) ![그림][cover]
[![작은 그림](/thumb)](/large "보기")

[cover]: /cover.jpg "표지"

${example}`;
  const view = await readOriginal(url, async () => response('# 제목\n\n' + body));
  expect(view.markdown).toBe(body
    .replace('/images/blog/', 'https://developers.openai.com/images/blog/')
    .replace('/blog/post', 'https://developers.openai.com/blog/post')
    .replace('/poster', 'https://developers.openai.com/poster')
    .replace('/docs?', 'https://developers.openai.com/docs?')
    .replace('/thumb', 'https://developers.openai.com/thumb')
    .replace('/large', 'https://developers.openai.com/large')
    .replace('/cover.jpg', 'https://developers.openai.com/cover.jpg'));
});

it('한국어판이 404이면 같은 slug의 영어 Markdown으로 읽는다', async () => {
  const fetchPage = vi.fn(async (address: string) => address.includes('ko-KR')
    ? { ...response(''), status: 404 } : response('# English\n\nFull text', address));
  expect(await readOriginal(url, fetchPage)).toMatchObject({ title: 'English', markdown: 'Full text' });
  expect(fetchPage.mock.calls.map(([address]) => address)).toEqual([url + '.md', 'https://developers.openai.com/blog/new-post.md']);
});

it.each([403, 429, 503])('%i는 영어로 재요청하지 않고 기존 차단 정책에 전달한다', async (status) => {
  const fetchPage = vi.fn(async () => ({ ...response(''), status, retryAfter: '60' }));
  await expect(readOriginal(url, fetchPage)).rejects.toMatchObject({ httpStatus: status, retryAfter: '60' });
  expect(fetchPage).toHaveBeenCalledTimes(1);
});

it('다른 문서·HTML·색인 안내만 있는 응답이나 차단 안내를 본문으로 저장하지 않는다', async () => {
  for (const page of [
    response('# 다른 글\n본문', url + '-other.md'),
    response('# 다른 사이트\n본문', 'https://example.org/ko-KR/blog/new-post.md'),
    { ...response('# 제목\n본문'), contentType: 'text/html' },
  ]) {
    await expect(readOriginal(url, async () => page)).rejects.toMatchObject({ reason: 'not-html' });
  }
  for (const html of ['제목 없음', '# 제목\n\n' + notice, '# 제목\n\nVerify you are human']) {
    await expect(readOriginal(url, async () => response(html))).rejects.toMatchObject({ reason: 'empty' });
  }
});

it('다른 호스트와 목록·주제 페이지에서 Markdown 허용 범위를 넓히지 않는다', async () => {
  for (const address of [url.replace('openai.com', 'openai.com.example.org'), url + '/other', url.replace('/new-post', '')]) {
    const fetchPage = vi.fn(async () => response('# 제목\n본문', address));
    await expect(readOriginal(address, fetchPage)).rejects.toMatchObject({ reason: 'not-html' });
    expect(fetchPage).toHaveBeenCalledExactlyOnceWith(address);
  }
});
