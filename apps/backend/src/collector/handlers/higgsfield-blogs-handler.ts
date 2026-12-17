/** Higgsfield 커뮤니티 블로그 인기 급상승 목록(HTML)에서 글을 뽑는 Handler. 공식 RSS가 없다. */
import * as cheerio from 'cheerio';
import type { EntryDraft } from '../../shared/entry-draft.ts';
import { defineHandler } from './define-handler.ts';
import { toSummaryText } from './summary-text.ts';

const BASE_URL = 'https://higgsfield.ai';
const BLOGS_LIST_URL = `${BASE_URL}/ko/community/blogs`;

/** TanStack Router 직렬화 객체에서 글 하나가 시작하는 패턴(`{id:"<uuid>",folderId:`). */
const POST_OBJECT_START = /\{id:"([0-9a-f-]{36})",folderId:/g;

/** TanStack Router 직렬화 스크립트에서 뽑은 블로그 글 메타데이터. */
export type HiggsfieldBlogItem = {
  id: string;
  title: string;
  subtitle?: string;
  slug: string;
  publishedAt?: string;
  authorUsername: string;
  likesCount?: number;
  viewsCount?: number;
  contentUrl?: string;
};

/** JS 문자열 리터럴(따옴표 안쪽 내용)을 실제 문자열로 푼다. */
function decodeJsStringLiteral(encoded: string): string {
  try {
    return JSON.parse(`"${encoded}"`) as string;
  } catch {
    return encoded;
  }
}

/** 객체 조각에서 `key:"..."` 문자열 필드를 꺼낸다. */
function readStringField(chunk: string, key: string): string | undefined {
  const match = new RegExp(`(?:^|[,{])${key}:"((?:\\\\.|[^"\\\\])*)"`).exec(chunk);
  return match ? decodeJsStringLiteral(match[1]) : undefined;
}

/** 객체 조각에서 `key:123` 숫자 필드를 꺼낸다. */
function readNumberField(chunk: string, key: string): number | undefined {
  const match = new RegExp(`(?:^|[,{])${key}:(\\d+)`).exec(chunk);
  return match ? Number(match[1]) : undefined;
}

/**
 * 객체 조각에서 작성자 `username`을 읽는다.
 * TanStack Router가 같은 작성자 객체를 `$R[n]` 참조로 재사용할 수 있어 참조 표를 함께 유지한다.
 */
function readAuthorUsername(chunk: string, authorRefs: Map<string, string>): string | undefined {
  const inlineMatch = /author:(?:\$R\[(\d+)\]=)?\{[^}]*username:"((?:\\.|[^"\\])*)"/.exec(chunk);
  if (inlineMatch) {
    const username = decodeJsStringLiteral(inlineMatch[2]);
    if (inlineMatch[1]) authorRefs.set(inlineMatch[1], username);
    return username;
  }
  const refMatch = /author:\$R\[(\d+)\]/.exec(chunk);
  return refMatch ? authorRefs.get(refMatch[1]) : undefined;
}

/**
 * Higgsfield 커뮤니티 블로그 HTML의 TanStack Router 직렬화 데이터에서 인기 급상승 글 목록을 뽑는다.
 *
 * @param html - `https://higgsfield.ai/ko/community/blogs` 응답 HTML.
 * @returns 페이지가 내려준 순서 그대로의 `EntryDraft` 목록.
 */
export function parseHiggsfieldBlogsPage(html: string): EntryDraft[] {
  const $ = cheerio.load(html);
  const scriptText = $('script')
    .map((_, element) => $(element).text())
    .get()
    .find((text) => text.includes('$_TSR.router=') && text.includes('contentUrl:'));
  if (!scriptText) return [];

  const starts = [...scriptText.matchAll(POST_OBJECT_START)];
  const authorRefs = new Map<string, string>();
  const seenIds = new Set<string>();
  const drafts: EntryDraft[] = [];

  for (let index = 0; index < starts.length; index += 1) {
    const match = starts[index];
    const startIndex = match.index;
    const endIndex = index + 1 < starts.length ? starts[index + 1].index : Math.min(scriptText.length, startIndex + 4000);
    const chunk = scriptText.slice(startIndex, endIndex);

    const id = match[1];
    if (seenIds.has(id)) continue;

    const title = readStringField(chunk, 'title')?.trim();
    const slug = readStringField(chunk, 'slug')?.trim();
    const authorUsername = readAuthorUsername(chunk, authorRefs)?.trim();
    if (!title || !slug || !authorUsername) continue;

    seenIds.add(id);
    const subtitle = readStringField(chunk, 'subtitle');
    const publishedAtRaw = readStringField(chunk, 'publishedAt');
    const publishedAt = publishedAtRaw ? new Date(publishedAtRaw) : undefined;
    const likesCount = readNumberField(chunk, 'likesCount');
    const viewsCount = readNumberField(chunk, 'viewsCount');
    const contentUrl = readStringField(chunk, 'contentUrl');

    const item: HiggsfieldBlogItem = {
      id,
      title,
      subtitle,
      slug,
      publishedAt: publishedAtRaw,
      authorUsername,
      likesCount,
      viewsCount,
      contentUrl,
    };

    drafts.push({
      url: `${BASE_URL}/ko/@${encodeURIComponent(authorUsername)}/blogs/${encodeURIComponent(slug)}`,
      title,
      externalId: id,
      publishedAt: publishedAt && !Number.isNaN(publishedAt.getTime()) ? publishedAt : undefined,
      author: authorUsername,
      summary: toSummaryText(subtitle),
      metrics: likesCount !== undefined || viewsCount !== undefined ? { ...(likesCount !== undefined && { score: likesCount }), ...(viewsCount !== undefined && { viewsCount }) } : undefined,
      raw: item,
    });
  }

  return drafts;
}

/** Higgsfield 커뮤니티 블로그 인기 급상승 글을 가져오는 Handler. */
export const higgsfieldBlogsHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    const html = await httpClient(BLOGS_LIST_URL, { responseType: 'text' });
    return parseHiggsfieldBlogsPage(html);
  },
});
