/** RSS와 Atom을 읽는 일반 Handler. YouTube 채널 RSS도 이 Handler로 수집한다. */
import Parser from 'rss-parser';
import { defineHandler } from './define-handler.ts';
import { toSummaryText } from './summary-text.ts';

type RssFeedItem = {
  /** Atom(YouTube 등)의 고유 식별자. */
  id?: string;
  /** RSS·Atom 작성자. Google 블로그처럼 중첩 객체로 올 수 있다. */
  author?: unknown;
  /** Medium 등 `<description>` 없이 `<content:encoded>`만 제공하는 RSS 본문. */
  'content:encoded'?: string;
};

const feedParser = new Parser<Record<string, unknown>, RssFeedItem>();

/**
 * rss-parser가 돌려준 작성자 값에서 이름 문자열을 꺼낸다.
 * 일반 RSS·Atom은 문자열이지만, Google 블로그처럼 RSS 2.0에 중첩 `<author><name>…</name></author>`를 쓰는 피드는
 * `{ name: ['…'] }` 객체로 넘어온다.
 */
function extractAuthorName(rawAuthor: unknown): string | undefined {
  if (typeof rawAuthor === 'string') {
    const trimmed = rawAuthor.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
  if (typeof rawAuthor === 'object' && rawAuthor !== null && 'name' in rawAuthor) {
    const nameField = (rawAuthor as { name?: unknown }).name;
    const firstName = Array.isArray(nameField) ? nameField[0] : nameField;
    if (typeof firstName === 'string') {
      const trimmed = firstName.trim();
      return trimmed.length > 0 ? trimmed : undefined;
    }
  }
  return undefined;
}

export const rssHandler = defineHandler<{ url: string; urlPrefix?: string }>({
  async fetchEntries({ url, urlPrefix }, { httpClient }) {
    const xml = await httpClient(url, { responseType: 'text' });
    const parsedFeed = await feedParser.parseString(xml);
    return parsedFeed.items
      .filter((item) => item.link && item.title && (!urlPrefix || item.link.startsWith(urlPrefix)))
      .map((item) => ({
        url: item.link!,
        title: item.title!,
        // RSS는 guid, Atom(YouTube 등)은 id에 고유 식별자가 있다.
        externalId: item.guid ?? item.id,
        publishedAt: item.isoDate ? new Date(item.isoDate) : undefined,
        author: extractAuthorName(item.creator ?? item.author),
        // rss-parser의 contentSnippet은 들여쓰기된 첫 문단을 잃는 경우가 있어(Product Hunt) 본문 HTML에서 직접 뽑는다.
        // Medium처럼 `<description>` 없이 `<content:encoded>`만 주는 RSS도 요약이 비지 않게 읽는다.
        summary: toSummaryText(item.content ?? item['content:encoded'] ?? item.contentSnippet),
        raw: item,
      }));
  },
});
