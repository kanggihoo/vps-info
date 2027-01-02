/**
 * 잡코리아 AI·개발·데이터(`10031`) 신입 공고를 검색 결과 HTML의 `__next_f` JSON에서 뽑는 Handler.
 * 공식 API는 없고 검색 페이지가 SSR로 내려주는 React Query 상태를 파싱한다. 최신 등록순이며 새 공고만 Entry가 된다.
 */
import { defineHandler } from './define-handler.ts';

const SEARCH_URL = 'https://www.jobkorea.co.kr/Search/';

/**
 * 잡코리아 `AI·개발·데이터` (`10031`) 하위 직무 코드 전체 목록 (26개, `/Search/api/codes/jobClassification` 기준).
 * 나중에 필터를 빠르게 바꾸려면 아래 배열에서 주석만 토글하면 된다.
 *
 * 포함 (17개):
 * - 1000229 백엔드개발자
 * - 1000230 프론트엔드개발자
 * - 1000231 웹개발자
 * - 1000232 앱개발자
 * - 1000233 시스템엔지니어
 * - 1000234 네트워크엔지니어
 * - 1000235 DBA
 * - 1000236 데이터엔지니어
 * - 1000237 데이터사이언티스트
 * - 1000238 보안엔지니어
 * - 1000239 소프트웨어개발자
 * - 1000242 AI/ML엔지니어
 * - 1000244 클라우드엔지니어
 * - 1000245 웹퍼블리셔
 * - 1000247 QA
 * - 1000418 데이터분석가
 * - 1000423 AI서비스개발자
 *
 * 제외 (9개):
 * - 1000240 게임개발자
 * - 1000241 하드웨어개발자
 * - 1000243 블록체인개발자
 * - 1000246 IT컨설팅
 * - 1000417 AI/ML연구원
 * - 1000419 데이터라벨러
 * - 1000420 프롬프트엔지니어
 * - 1000421 AI보안전문가
 * - 1000422 MLOps엔지니어
 */
export const JOBKOREA_DEV_DUTY_CODES = [
  '1000229', // 백엔드개발자
  '1000230', // 프론트엔드개발자
  '1000231', // 웹개발자
  '1000232', // 앱개발자
  '1000233', // 시스템엔지니어
  '1000234', // 네트워크엔지니어
  '1000235', // DBA
  '1000236', // 데이터엔지니어
  '1000237', // 데이터사이언티스트
  '1000238', // 보안엔지니어
  '1000239', // 소프트웨어개발자
  // '1000240', // 게임개발자 (제외)
  // '1000241', // 하드웨어개발자 (제외)
  '1000242', // AI/ML엔지니어
  // '1000243', // 블록체인개발자 (제외)
  '1000244', // 클라우드엔지니어
  '1000245', // 웹퍼블리셔
  // '1000246', // IT컨설팅 (제외)
  '1000247', // QA
  // '1000417', // AI/ML연구원 (제외)
  '1000418', // 데이터분석가
  // '1000419', // 데이터라벨러 (제외)
  // '1000420', // 프롬프트엔지니어 (제외)
  // '1000421', // AI보안전문가 (제외)
  // '1000422', // MLOps엔지니어 (제외)
  '1000423', // AI서비스개발자
] as const;

const SEARCH_QUERY = {
  careerType: 1,
  tabType: 'recruit',
  Ord: 'RegDtDesc',
  duty: JOBKOREA_DEV_DUTY_CODES.join(','),
  Page_No: 1,
};

const DEFAULT_MAX_PAGES = 3;
// 학원·교육원의 국비지원 홍보 글이 개발 직무 태그를 끼워 넣어 섞여 오는 것을 제목 기준으로 제외한다.
// 업종(`학원·어학원·교육원`)으로 자르면 에듀테크 기업의 실제 개발자 공고까지 빠지므로 제목만 본다.
const EXCLUDED_TITLE_PATTERN = /국비지원|국비교육|국비무료|훈련생\s*모집/;

export type JobKoreaParams = {
  /** 최대 조회 페이지 수 (페이지당 20건, 평상시 기본 3페이지). */
  maxPages?: number;
  /** 이 날짜(YYYY-MM-DD 또는 ISO) 이전 `createdAt` 공고를 만나면 수집을 중단한다. */
  publishedSince?: string;
};

const CAREER_LABELS: Record<string, string> = {
  '1': '신입',
  '2': '경력',
  '3': '신입·경력',
  '4': '경력 무관',
};

type JobKoreaSearchItem = {
  id?: string | number;
  legacyJobNo?: string | number;
  title?: string;
  companyName?: string;
  postingCompanyName?: string;
  createdAt?: string;
  careerType?: string | number;
  applicationPeriod?: { start?: string; end?: string };
  jobClassificationOrIndustry?: string;
  _internal_keywordList?: string[];
};

function parseJsonObjectAt(text: string, start: number): unknown {
  if (text[start] !== '{') return undefined;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth += 1;
    else if (ch === '}' && --depth === 0) {
      try {
        return JSON.parse(text.slice(start, i + 1));
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

function decodeNextFlightPayload(html: string): string {
  const chunks: string[] = [];
  const pattern = /self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g;
  for (const match of html.matchAll(pattern)) {
    try {
      const decoded = JSON.parse(match[1]);
      if (typeof decoded === 'string') chunks.push(decoded);
    } catch {
      continue;
    }
  }
  return chunks.join('');
}

function parseDeadline(end: string | undefined): { deadline?: string; alwaysOpen?: boolean } {
  if (!end) return { alwaysOpen: true };
  const date = /^\d{4}-\d{2}-\d{2}/.exec(end)?.[0];
  if (!date) return {};
  // 잡코리아는 상시 채용 마감일을 2070-01-01로 내려준다.
  if (Number(date.slice(0, 4)) >= 2060) return { alwaysOpen: true };
  return { deadline: date };
}

function parseTags(raw: string | undefined, keywords: string[] | undefined): string[] | undefined {
  const parts = (raw ?? '').split(',').map((item) => item.trim()).filter(Boolean);
  const merged = [...new Set([...parts, ...(keywords ?? []).map((item) => item.trim()).filter(Boolean)])];
  return merged.length > 0 ? merged : undefined;
}

function parsePublishedAt(value: string | undefined): Date | undefined {
  if (!value) return undefined;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** 검색 결과 HTML의 `__next_f` payload에서 공고 목록을 꺼내 EntryDraft로 바꾼다. */
export function parseJobKoreaSearchPage(html: string) {
  const payload = decodeNextFlightPayload(html);
  const marker = '"legacyJobNo"';
  const items: JobKoreaSearchItem[] = [];
  const seen = new Set<string>();
  let from = 0;
  while (from < payload.length) {
    const idx = payload.indexOf(marker, from);
    if (idx === -1) break;
    const start = payload.lastIndexOf('{', idx);
    from = idx + marker.length;
    if (start === -1) continue;
    const candidate = parseJsonObjectAt(payload, start);
    if (!candidate || typeof candidate !== 'object') continue;
    const item = candidate as JobKoreaSearchItem;
    const id = item.id !== undefined ? String(item.id) : '';
    const title = item.title?.trim() ?? '';
    if (!/^\d+$/.test(id) || seen.has(id) || !title || EXCLUDED_TITLE_PATTERN.test(title)) continue;
    seen.add(id);
    items.push(item);
  }

  return items.map((item) => {
    const id = String(item.id);
    const career = CAREER_LABELS[String(item.careerType ?? '')];
    return {
      url: `https://www.jobkorea.co.kr/Recruit/GI_Read/${id}`,
      title: item.title!.trim(),
      externalId: id,
      publishedAt: parsePublishedAt(item.createdAt),
      author: (item.companyName || item.postingCompanyName)?.trim() || undefined,
      extra: {
        career,
        ...parseDeadline(item.applicationPeriod?.end),
        tags: parseTags(item.jobClassificationOrIndustry, item._internal_keywordList),
      },
      raw: item,
    };
  });
}

export const jobkoreaHandler = defineHandler<JobKoreaParams>({
  async fetchEntries(params, { httpClient }) {
    const maxPages = Math.max(1, params.maxPages ?? DEFAULT_MAX_PAGES);
    const cutoffMs = params.publishedSince ? Date.parse(params.publishedSince) : undefined;
    const seen = new Set<string>();
    const results: ReturnType<typeof parseJobKoreaSearchPage> = [];

    for (let page = 1; page <= maxPages; page += 1) {
      const html = await httpClient(SEARCH_URL, { query: { ...SEARCH_QUERY, Page_No: page }, responseType: 'text' });
      const drafts = parseJobKoreaSearchPage(html);
      if (drafts.length === 0) break;

      let reachedCutoff = false;
      for (const draft of drafts) {
        if (cutoffMs !== undefined && Number.isFinite(cutoffMs) && draft.publishedAt && draft.publishedAt.getTime() < cutoffMs) {
          reachedCutoff = true;
          continue;
        }
        if (seen.has(draft.externalId)) continue;
        seen.add(draft.externalId);
        results.push(draft);
      }
      if (reachedCutoff) break;
    }

    return results;
  },
});
