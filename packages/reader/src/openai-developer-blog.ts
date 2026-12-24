/** OpenAI 개발자 블로그는 HTML에서 일부 섹션이 빠지므로 공식 Markdown을 읽는다. */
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

// 원문의 코드 예시나 링크 문구는 그대로 두고 실제 링크와 이미지의 루트 상대 경로만 보완한다.
function resolveLinks(markdown: string): string {
  const nodes = [...fromMarkdown(markdown).children];
  const offsets: number[] = [];
  for (const node of nodes) {
    if ('children' in node) nodes.push(...node.children);
    if ((node.type !== 'link' && node.type !== 'image') || !node.position || !/^\/(?!\/)/.test(node.url)) continue;
    const { start, end } = node.position;
    const source = markdown.slice(start.offset, end.offset);
    const destination = source.lastIndexOf('](' + node.url);
    if (destination >= 0) offsets.push(start.offset! + destination + 2);
  }
  for (const offset of offsets.sort((a, b) => b - a)) {
    markdown = markdown.slice(0, offset) + ORIGIN + markdown.slice(offset);
  }
  return markdown;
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
