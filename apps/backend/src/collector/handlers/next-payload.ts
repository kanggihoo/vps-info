/** Next.js가 HTML에 나눠 넣은 React Server Components 문자열을 합친다. */
import type { CheerioAPI } from 'cheerio';

/** 조각의 경계가 JSON 필드 안에 있을 수 있어 순서대로 합친 뒤 호출자가 해석한다. */
export function readNextPayload($: CheerioAPI): string {
  return $('script')
    .map((_, element) => $(element).text())
    .get()
    .flatMap((scriptText) => [...scriptText.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g)])
    .map((match) => JSON.parse(match[1]) as string)
    .join('');
}
