/** Claude 변경 로그의 한국어 목록 페이지(HTML)에서 글을 뽑는 Handler. 공식 RSS는 영어뿐이고 제품으로 거를 수 없어 쓰지 않는다. */
import * as cheerio from 'cheerio';
import { defineHandler } from './define-handler.ts';
import { toSummaryText } from './summary-text.ts';

const BASE_URL = 'https://claude.com';
/** 제품 필터는 같은 이름의 파라미터를 반복해서 건다. */
const CHANGELOG_URL = `${BASE_URL}/ko/changelog?product=claude-code&product=claude-developer-platform`;

/** 목록의 글마다 제목 링크·게시일·요약을 읽는다. 클래스 이름은 빌드마다 바뀔 수 있어 태그 구조만 본다. */
export function parseChangelogPage(html: string) {
  const $ = cheerio.load(html);
  return $('article')
    .toArray()
    .flatMap((element) => {
      const article = $(element);
      const link = article.find('h2 a[href^="/ko/changelog/"]').first();
      const path = link.attr('href');
      const title = link.text().trim();
      if (!path || !title) return [];
      // 게시일은 제목보다 앞에 있어 글 안에서 처음 나오는 날짜다.
      const date = /(\d{4})년 (\d{1,2})월 (\d{1,2})일/.exec(article.text());
      return {
        url: new URL(path, BASE_URL).href,
        title,
        publishedAt: date ? new Date(Date.UTC(Number(date[1]), Number(date[2]) - 1, Number(date[3]))) : undefined,
        summary: toSummaryText(article.find('p').first().text()),
        raw: { path, dateText: date?.[0] },
      };
    });
}

export const claudeChangelogHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    return parseChangelogPage(await httpClient(CHANGELOG_URL, { responseType: 'text' }));
  },
});
