/** OpenAI 개발자 블로그는 HTML에서 일부 섹션이 빠지므로 공식 Markdown을 읽는다. */
import { load } from 'cheerio';
import { fromMarkdown } from 'mdast-util-from-markdown';
import type { ReaderView } from '@trendboda/api-types';
import { type OriginalPage, type OriginalPageFetcher, ReaderFailure } from './original-page.ts';

const ORIGIN = 'https://developers.openai.com';

/** 한국어 개별 글만 변환한다. 목록과 주제 페이지는 일반 HTML로 읽는다. */
export function openaiBlogSlug(url: string): string | undefined {
  return /^https:\/\/developers\.openai\.com\/ko-KR\/blog\/([a-z0-9-]+)\/?$/.exec(url)?.[1];
}

/** 한국어 번역이 없을 때만 같은 글의 영어 Markdown을 요청한다. */
export async function fetchOpenaiBlogMarkdown(slug: string, fetchPage: OriginalPageFetcher) {
  const page = await fetchPage(`${ORIGIN}/ko-KR/blog/${slug}.md`);
  return page.status === 404 ? fetchPage(`${ORIGIN}/blog/${slug}.md`) : page;
}

// 공식 Markdown에는 여러 줄짜리 <figure>와 <img>도 있다. alt나 코드에 적힌 예시를 바꾸지 않도록 속성 위치를 쓴다.
function htmlLinkOffsets(source: string, start: number) {
  const document = load(source, { sourceCodeLocationInfo: true }, false);
  const offsets: number[] = [];
  for (const element of document('a, img, video, source')) {
    const location = element.sourceCodeLocation as { attrs?: Record<string, { startOffset: number; endOffset: number }> } | undefined;
    for (const name of ['href', 'src', 'poster']) {
      const attribute = location?.attrs?.[name];
      if (!attribute) continue;
      const value = source.slice(attribute.startOffset, attribute.endOffset);
      const prefix = /^[^=]+=\s*["']?\s*(?=\/(?!\/))/.exec(value);
      if (prefix) offsets.push(start + attribute.startOffset + prefix[0].length);
    }
  }
  return offsets;
}

// 원문을 다시 직렬화하지 않고 루트 상대 경로 앞에만 사이트 주소를 넣는다.
function resolveLinks(markdown: string): string {
  const nodes = [...fromMarkdown(markdown).children];
  const offsets: number[] = [];
  for (const node of nodes) {
    if ('children' in node) for (const child of node.children) nodes.push(child);
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) continue;
    if (node.type === 'html') {
      offsets.push(...htmlLinkOffsets(markdown.slice(start, end), start));
    } else if ((node.type === 'link' || node.type === 'image' || node.type === 'definition') && /^\/(?!\/)/.test(node.url)) {
      // 링크 문구에 이미지가 들어갈 수 있고 URL의 엔티티는 파서가 이미 디코딩했다.
      const labelEnd = node.type === 'link' ? node.children.at(-1)?.position?.end.offset ?? start : start;
      const marker = node.type === 'definition' ? /\]:\s*<?\/(?!\/)/ : /\]\(\s*<?\/(?!\/)/;
      const match = marker.exec(markdown.slice(labelEnd, end));
      if (match) offsets.push(labelEnd + match.index + match[0].length - 1);
    }
  }
  let cursor = 0;
  const parts = [];
  for (const offset of offsets.sort((a, b) => a - b)) {
    parts.push(markdown.slice(cursor, offset), ORIGIN);
    cursor = offset;
  }
  return parts.join('') + markdown.slice(cursor);
}

/** 문서 색인 안내와 중복 제목을 본문에서 빼고, Markdown 응답만 허용한다. */
export function parseOpenaiBlogMarkdown(page: OriginalPage, slug: string): ReaderView {
  const url = new URL(page.finalUrl);
  if (url.origin !== ORIGIN || ![`/ko-KR/blog/${slug}.md`, `/blog/${slug}.md`].includes(url.pathname) ||
      !/^text\/markdown(?:;|$)/i.test(page.contentType)) {
    throw new ReaderFailure('not-html', 'OpenAI 개발자 블로그의 Markdown 응답이 아닙니다');
  }
  const heading = /^# (.+)\r?\n/.exec(page.html);
  if (!heading) throw new ReaderFailure('empty', 'OpenAI 개발자 블로그 제목이 없습니다');
  const body = page.html.slice(heading[0].length).trim()
    .replace(/^> For the complete documentation index, see \[llms\.txt\]\(\/llms\.txt\)\.[^\n]*/, '').trim();
  return { title: heading[1].trim(), markdown: resolveLinks(body), siteName: 'OpenAI Developers', byline: null };
}
