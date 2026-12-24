/** OpenAI 개발자 블로그의 한국어 목록을 읽는다. 사이트 RSS에는 블로그 글이 없다. */
import { load } from 'cheerio';
import { defineHandler } from './define-handler.ts';
import { toSummaryText } from './summary-text.ts';

const HOME_URL = 'https://developers.openai.com/ko-KR';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 목록에 연도가 없어 개발자 홈의 같은 글에서 연도를 얻는다. 이전 글의 상세 요청은 하지 않는다. */
export function parseOpenaiDeveloperBlogPage(html: string, homeHtml: string) {
  const $ = load(html);
  const home = load(homeHtml);
  let previous: Date | undefined;
  return $('main a[href^="/ko-KR/blog/"]').toArray().flatMap((element) => {
    const card = $(element);
    const path = card.attr('href')!;
    const slug = /^\/ko-KR\/blog\/([a-z0-9-]+)\/?$/.exec(path)?.[1];
    if (!slug) return [];
    const dateText = card.children('.text-secondary').first().text().trim();
    const [, monthName, dayText] = /^([A-Z][a-z]{2}) (\d{1,2})$/.exec(dateText) ?? [];
    const month = MONTHS.indexOf(monthName);
    const day = Number(dayText);
    let year: number;
    if (!previous) {
      const date = /(\d{4})년 (\d{1,2})월 (\d{1,2})일/.exec(home(`main a[href="${path}"] span`).text());
      if (!date || Number(date[2]) !== month + 1 || Number(date[3]) !== day) {
        throw new Error('OpenAI 개발자 홈과 블로그의 최신 게시일이 일치하지 않습니다');
      }
      year = Number(date[1]);
    } else {
      // 최신순에서 1월 다음에 12월이 오면 전년도다. 같은 달 안에서는 날짜가 역전된 글도 있다.
      year = previous.getUTCFullYear() - (month > previous.getUTCMonth() ? 1 : 0);
    }
    const publishedAt = new Date(Date.UTC(year, month, day));
    if (publishedAt.getUTCMonth() !== month || publishedAt.getUTCDate() !== day) {
      throw new Error(`OpenAI 개발자 블로그 게시일을 확인할 수 없습니다: ${dateText}`);
    }
    previous = publishedAt;
    const title = card.find('.line-clamp-2').text().trim();
    if (!title) return [];
    const summary = card.find('p').first().text().trim();
    return {
      url: new URL(path, HOME_URL).href, externalId: slug, title, publishedAt,
      summary: toSummaryText(summary), raw: { path, dateText, title, summary },
    };
  });
}

/** 두 목록만 요청하고 게시일 하한은 공통 수집 규칙에 맡긴다(ADR-0006). */
export const openaiDeveloperBlogHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    const html = await httpClient(`${HOME_URL}/blog`, { responseType: 'text' });
    const homeHtml = await httpClient(HOME_URL, { responseType: 'text' });
    return parseOpenaiDeveloperBlogPage(html, homeHtml);
  },
});
