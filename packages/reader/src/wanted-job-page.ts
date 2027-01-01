/**
 * 원티드 공고 상세 페이지(`/wd/<id>`)를 Markdown으로 바꾼다(ADR-0013). 결과는 저장하지 않는다.
 *
 * 이 페이지는 Next.js가 서버에서 그려 보내며 공고 내용을 `__NEXT_DATA__`의 `initialData`에 함께 싣는다.
 * defuddle로 화면을 긁는 것보다 이 데이터를 읽는 편이 구조가 바뀌어도 덜 깨진다.
 */
import * as cheerio from 'cheerio';
import type { ReaderView } from '@trendboda/api-types';
import { ReaderFailure } from './original-page.ts';

/** `initialData` 중 쓰는 필드. 글 내용은 "ㆍ"로 시작하는 줄이 이어진 평문이다. */
type WantedJobDetail = {
  position?: string;
  company?: { company_name?: string };
  requirements?: string;
  main_tasks?: string;
  preferred_points?: string;
  hire_rounds?: string;
  benefits?: string;
  intro?: string;
  employment_type?: string;
  is_remote_work?: boolean;
  /** 마감일(`2026-10-31T00:00:00`). 상시 채용이면 비어 있다. */
  due_time?: string | null;
  /** 기업 자체 채용 사이트로 지원하는 공고의 지원 주소. 원티드로 지원하는 공고는 비어 있다. */
  out_link?: string | null;
};

/** 신입이 가장 먼저 보는 순서. 자격 요건 → 주요 업무 → 우대 사항 → 채용 전형 → 복지 → 회사 소개. */
const SECTIONS = [
  ['requirements', '자격 요건'],
  ['main_tasks', '주요 업무'],
  ['preferred_points', '우대 사항'],
  ['hire_rounds', '채용 전형'],
  ['benefits', '혜택 및 복지'],
  ['intro', '회사 소개'],
] as const;

const EMPLOYMENT_LABELS: Record<string, string> = { regular: '정규직', intern: '인턴', contract: '계약직' };

/** 원티드 공고 상세 페이지 주소인지. */
export function isWantedJobUrl(url: string): boolean {
  return /^https:\/\/www\.wanted\.co\.kr\/wd\/\d+/.test(url);
}

/**
 * 글 내용의 "ㆍ" 줄 목록을 Markdown 목록으로 바꾼다. 나머지 줄은 줄바꿈을 지킨 문단이 된다.
 * 줄 앞의 `#`·`>`·숫자 목록 표시는 Markdown 문법으로 읽히지 않게 막는다.
 */
function toMarkdownLines(text: string): string {
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => (/^[ㆍ·•]/.test(line) ? `- ${line.slice(1).trim()}` : `${line.replace(/^([#>]|\d+[.)])/, '\\$1')}  `))
    .join('\n');
}

/** http(s) 주소만 링크로 쓴다. 다른 스킴(`javascript:` 등)은 버린다. */
function toHttpUrl(value: string | null | undefined): string | undefined {
  try {
    const url = new URL(value ?? '');
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * JSON 문자열에서 `start` 위치(`{`)부터 대응하는 닫는 `}`까지 잘라 객체로 파싱한다.
 * 문자열 리터럴 안의 중괄호와 이스케이프 문자는 건너뛴다.
 */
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

/** Next.js App Router(`self.__next_f.push([1, "..."])`) payload에서 `initialData`를 찾는다. */
function extractNextFlightJob($: cheerio.CheerioAPI): WantedJobDetail | undefined {
  const chunks: string[] = [];
  for (const element of $('script')) {
    const content = $(element).html();
    if (!content?.includes('__next_f.push(')) continue;
    const match = /self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/.exec(content);
    if (!match) continue;
    try {
      const decoded = JSON.parse(match[1]);
      if (typeof decoded === 'string') chunks.push(decoded);
    } catch {
      continue;
    }
  }
  const payload = chunks.join('');
  const marker = '"initialData":';
  let from = 0;
  while (from < payload.length) {
    const idx = payload.indexOf(marker, from);
    if (idx === -1) return undefined;
    const candidate = parseJsonObjectAt(payload, idx + marker.length);
    if (candidate && typeof candidate === 'object') {
      const job = candidate as WantedJobDetail;
      if (SECTIONS.some(([key]) => typeof job[key] === 'string' && job[key].trim())) return job;
    }
    from = idx + marker.length;
  }
  return undefined;
}

/**
 * 공고 상세 페이지 HTML에서 공고 내용을 뽑아 Markdown으로 돌려준다.
 * Pages Router(`__NEXT_DATA__`)와 App Router(`__next_f`) 형식을 모두 지원한다.
 *
 * @throws {ReaderFailure} 공고 데이터가 없거나 본문이 비었을 때(`empty`)
 */
export function readWantedJob(html: string): ReaderView {
  const $ = cheerio.load(html);
  const nextData = $('script#__NEXT_DATA__').html();
  let job: WantedJobDetail | undefined;
  try {
    job = nextData ? (JSON.parse(nextData) as { props?: { pageProps?: { initialData?: WantedJobDetail } } }).props?.pageProps?.initialData : undefined;
  } catch {
    job = undefined;
  }
  job ??= extractNextFlightJob($);
  const sections = job ? SECTIONS.filter(([key]) => job[key]?.trim()).map(([key, heading]) => `## ${heading}\n\n${toMarkdownLines(job[key] ?? '')}`) : [];
  if (!job || sections.length === 0) throw new ReaderFailure('empty', '원티드 공고 내용을 찾지 못했습니다');

  const deadline = /^\d{4}-\d{2}-\d{2}/.exec(job.due_time ?? '')?.[0];
  const facts = [EMPLOYMENT_LABELS[job.employment_type ?? ''], job.is_remote_work ? '원격 근무' : undefined, deadline ? `마감 ${deadline}` : undefined]
    .filter(Boolean)
    .join(' · ');
  const outLink = toHttpUrl(job.out_link);
  const header = [facts, outLink ? `[기업 채용 사이트에서 지원](${outLink})` : undefined].filter(Boolean).join('\n\n');
  return {
    title: job.position?.trim() || null,
    markdown: [header, ...sections].filter(Boolean).join('\n\n'),
    siteName: '원티드',
    byline: job.company?.company_name?.trim() || null,
    deadline,
  };
}
