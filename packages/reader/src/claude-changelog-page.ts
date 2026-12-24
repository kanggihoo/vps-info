/**
 * Claude 변경 로그 개별 글(`/changelog/<slug>`, `/ko/changelog/<slug>`)에서 해당 글의 본문만 Markdown으로 뽑는다.
 *
 * 상세 페이지는 짧은 본문(`<article>`) 아래에 "이전 업데이트" 목록(`<article data-post>`)과 필터 태그(`<dl>`)를 함께 그린다.
 * 페이지 전체를 defuddle에 넘기면 다른 글의 요약 목록과 빈 메타데이터 라벨까지 본문에 섞이므로,
 * 해당 글의 리드·본문·관련 링크만 추려 변환한다.
 */
import * as cheerio from 'cheerio';
import { Defuddle } from 'defuddle/node';
import { parseHTML } from 'linkedom';
import type { ReaderView } from '@trendboda/api-types';
import { type OriginalPage, ReaderFailure } from './original-page.ts';

const CLAUDE_ORIGIN = 'https://claude.com';
const CHANGELOG_POST_PATH = /^\/(?:[a-z]{2}(?:-[a-z]{2})?\/)?changelog\/[^/]+\/?$/i;

/** Claude 변경 로그 개별 글 주소인지 판별한다. 목록 페이지(`/changelog`)와 RSS(`.xml`)는 제외한다. */
export function isClaudeChangelogUrl(url: string): boolean {
  const parsed = URL.parse(url);
  if (!parsed || parsed.origin !== CLAUDE_ORIGIN) return false;
  return CHANGELOG_POST_PATH.test(parsed.pathname) && !/\.xml$/i.test(parsed.pathname);
}

/** http(s) 주소만 링크로 허용한다. 상대 경로는 페이지 최종 주소 기준으로 푼다. */
function toHttpUrl(href: string | undefined, baseUrl: string): string | undefined {
  if (!href?.trim()) return undefined;
  const parsed = URL.parse(href.trim(), baseUrl);
  return parsed && (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : undefined;
}

/** 메타데이터 `<dl>`에서 태그 필터·공유 버튼을 빼고 목록(`<ul>`) 형태의 관련 링크만 Markdown 섹션으로 만든다. */
function extractRelatedLinks($: cheerio.CheerioAPI, main: ReturnType<cheerio.CheerioAPI>, baseUrl: string): string | undefined {
  const sections: string[] = [];
  for (const groupElement of main.find('dl > div').toArray()) {
    const group = $(groupElement);
    const items: string[] = [];
    for (const anchorElement of group.find('dd ul a[href]').toArray()) {
      const anchor = $(anchorElement);
      const href = toHttpUrl(anchor.attr('href'), baseUrl);
      const label = anchor.text().trim().replaceAll('[', '\\[').replaceAll(']', '\\]');
      if (href && label) items.push(`- [${label}](${href})`);
    }
    if (items.length === 0) continue;
    const heading = group.find('dt').first().text().trim() || '관련 링크';
    sections.push(`## ${heading}\n\n${items.join('\n')}`);
  }
  return sections.length > 0 ? sections.join('\n\n') : undefined;
}

/**
 * Claude 변경 로그 상세 HTML에서 "이전 업데이트" 목록과 메타데이터 라벨을 제외하고 해당 글만 Markdown으로 뽑는다.
 *
 * @throws {ReaderFailure} 해당 글의 `<article>`이 없거나 본문이 비었을 때(`empty`)
 */
export async function readClaudeChangelog(page: OriginalPage): Promise<ReaderView> {
  const $ = cheerio.load(page.html);
  const main = $('main').first();
  // 본문 `<article>`은 `data-post` 속성이 없고, 아래 "이전 업데이트" 카드들은 모두 `data-post`를 가진다.
  const articleHtml = main.find('article:not([data-post])').first().html()?.trim();
  if (!articleHtml) throw new ReaderFailure('empty', 'Claude 변경 로그 본문을 찾지 못했습니다');

  const title = main.find('h1').first().text().trim() || null;
  const lead = main.find('h1 + p').first().text().trim() || null;

  const isolated = parseHTML(`<!doctype html><html><body><article>${articleHtml}</article></body></html>`);
  const result = await Defuddle(isolated.document as unknown as Parameters<typeof Defuddle>[0], page.finalUrl, {
    markdown: true,
    useAsync: false,
  });
  const body = result.content?.trim() ?? '';
  if (!body) throw new ReaderFailure('empty', 'Claude 변경 로그 본문을 찾지 못했습니다');

  const relatedLinks = extractRelatedLinks($, main, page.finalUrl);
  const parts = [lead && !body.startsWith(lead) ? lead : undefined, body, relatedLinks].filter(
    (part): part is string => Boolean(part),
  );

  return {
    title,
    markdown: parts.join('\n\n'),
    siteName: 'Claude',
    byline: null,
  };
}
