/**
 * 잡코리아 공고 상세 페이지(`/Recruit/GI_Read/<id>`)를 Markdown으로 바꾼다.
 * 브라우저는 `self.__next_f` payload의 HTML을 `iframe srcdoc`으로 그리므로, 원본 HTML에서 직접 추출한다.
 * 이미지 전용 공고는 OCR 없이 `<img>` 링크를 Markdown 이미지로 보존한다.
 */
import * as cheerio from 'cheerio';
import { Defuddle } from 'defuddle/node';
import { parseHTML } from 'linkedom';
import type { ReaderView } from '@trendboda/api-types';
import { ReaderFailure } from './original-page.ts';

type JobPostingLdJson = {
  '@type'?: string;
  title?: string;
  description?: string;
  validThrough?: string;
  hiringOrganization?: { name?: string };
};

/** 잡코리아 공고 상세 페이지 주소인지 확인한다. */
export function isJobKoreaJobUrl(url: string): boolean {
  return /^https:\/\/www\.jobkorea\.co\.kr\/Recruit\/GI_Read\/\d+/.test(url);
}

function decodeNextFlightPayload(html: string): string {
  const chunks: string[] = [];
  for (const match of html.matchAll(/self\.__next_f\.push\(\[1,("(?:\\.|[^"\\])*")\]\)/g)) {
    try {
      const decoded = JSON.parse(match[1]);
      if (typeof decoded === 'string') chunks.push(decoded);
    } catch {
      continue;
    }
  }
  return chunks.join('');
}

function findJobPostingLdJson($: cheerio.CheerioAPI): JobPostingLdJson | undefined {
  for (const element of $('script[type="application/ld+json"]')) {
    const raw = $(element).html();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as JobPostingLdJson;
      if (parsed['@type'] === 'JobPosting') return parsed;
    } catch {
      continue;
    }
  }
  return undefined;
}

/**
 * `__next_f` Flight payload에서 `htmlContent`가 가리키는 `T<hex-byte-len>,` 레코드를 UTF-8 바이트 길이만큼 꺼낸다.
 * Next.js RSC의 `T` 레코드는 줄바꿈 없이 바로 다음 레코드(`<hex>:`)가 이어지므로 `\n`으로 자르면 뒷부분이 섞인다.
 */
function extractReferencedFlightHtml(payload: string): string | undefined {
  const ref = /"htmlContent":"\$([0-9a-f]+)"/.exec(payload);
  if (!ref) return undefined;
  const header = new RegExp(`(?:^|\\n)${ref[1]}:T([0-9a-f]+),`, 'm').exec(payload);
  if (!header) return undefined;
  const byteLen = Number.parseInt(header[1], 16);
  if (!Number.isSafeInteger(byteLen) || byteLen <= 0) return undefined;
  const buffer = Buffer.from(payload, 'utf8');
  const startByte = Buffer.byteLength(payload.slice(0, header.index + header[0].length), 'utf8');
  if (startByte + byteLen > buffer.length) return undefined;
  return buffer.subarray(startByte, startByte + byteLen).toString('utf8').trim() || undefined;
}

/** `__next_f` 안에서 공고 본문(`htmlContent` 참조 또는 `div#wrap` HTML) 조각을 꺼낸다. */
function extractDetailHtml(payload: string): string | undefined {
  const referenced = extractReferencedFlightHtml(payload);
  if (referenced) return referenced;
  const marker = '<div id="wrap">';
  const start = payload.indexOf(marker);
  if (start === -1) return undefined;
  const lineEnd = payload.indexOf('\n', start);
  const raw = lineEnd === -1 ? payload.slice(start) : payload.slice(start, lineEnd);
  return raw.trim() || undefined;
}

function extractImageMarkdown(detailHtml: string): string {
  const $ = cheerio.load(detailHtml);
  const seen = new Set<string>();
  const lines: string[] = [];
  for (const img of $('img')) {
    const src = $(img).attr('src')?.trim() ?? '';
    if (!/^https?:\/\/file\d*\.jobkorea\.co\.kr\/Mng\//.test(src) || seen.has(src)) continue;
    seen.add(src);
    const alt = $(img).attr('alt')?.trim() || '공고 이미지';
    lines.push(`![${alt}](${src})`);
  }
  return lines.join('\n\n');
}

/** 잡코리아 상세 페이지 HTML에서 제목·회사·마감일·본문(또는 이미지 링크)을 뽑는다. */
export async function readJobKoreaJob(html: string, url: string): Promise<ReaderView> {
  const $ = cheerio.load(html);
  const ld = findJobPostingLdJson($);
  const payload = decodeNextFlightPayload(html);
  const detailHtml = extractDetailHtml(payload);

  const parts: string[] = [];
  const deadline = /^\d{4}-\d{2}-\d{2}/.exec(ld?.validThrough ?? '')?.[0];
  if (deadline) parts.push(`마감 ${deadline}`);

  if (detailHtml) {
    const { document } = parseHTML(`<html><body><article>${detailHtml}</article></body></html>`);
    const result = await Defuddle(document as unknown as Parameters<typeof Defuddle>[0], url, { markdown: true, useAsync: false });
    const body = result.content?.trim() ?? '';
    if (body) {
      parts.push(body);
    } else {
      const images = extractImageMarkdown(detailHtml);
      if (images) parts.push(images);
    }
  }

  if (parts.length <= (deadline ? 1 : 0) && ld?.description?.trim()) {
    parts.push(ld.description.trim());
  }

  const markdown = parts.join('\n\n').trim();
  if (!markdown) throw new ReaderFailure('empty', '잡코리아 공고 내용을 찾지 못했습니다');

  return {
    title: ld?.title?.trim() || null,
    markdown,
    siteName: '잡코리아',
    byline: ld?.hiringOrganization?.name?.trim() || null,
    deadline,
  };
}
