/**
 * 잡코리아 공고 상세 페이지(`/Recruit/GI_Read/<id>`)를 Markdown으로 바꾼다.
 * 브라우저는 `self.__next_f` payload의 HTML을 `iframe srcdoc`으로 그리므로, 원본 HTML에서 직접 추출한다.
 * 이미지 전용 공고는 OCR 없이 `<img>` 링크를 Markdown 이미지로 보존한다.
 */
import * as cheerio from 'cheerio';
import { Defuddle } from 'defuddle/node';
import { parseHTML } from 'linkedom';
import type { ReaderView } from '@trendboda/api-types';
import { type OriginalBytesFetcher, ReaderFailure } from './original-page.ts';

type JobPostingLdJson = {
  '@type'?: string;
  title?: string;
  description?: string;
  validThrough?: string;
  hiringOrganization?: { name?: string };
};

const DESCRIPTION_S3_PATTERN = /^https:\/\/job-hub-files-prd-[a-z0-9-]+\.s3\.ap-northeast-2\.amazonaws\.com\/jobhub-descriptions\//;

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
 * `__next_f` Flight payload에서 `refId`의 `T<hex-byte-len>,` 레코드를 UTF-8 바이트 길이만큼 꺼낸다.
 * 직전 `T` 레코드가 줄바꿈 없이 끝나기도 하므로 `\n` 경계에 의존하지 않고 `startsWith` 조건으로 검증한다.
 */
function readFlightTextRecord(payload: string, refId: string, startsWith: (value: string) => boolean): string | undefined {
  const buffer = Buffer.from(payload, 'utf8');
  const pattern = new RegExp(`${refId}:T([0-9a-f]+),`, 'g');
  for (const match of payload.matchAll(pattern)) {
    const byteLen = Number.parseInt(match[1], 16);
    if (!Number.isSafeInteger(byteLen) || byteLen <= 0) continue;
    const startByte = Buffer.byteLength(payload.slice(0, match.index + match[0].length), 'utf8');
    if (startByte + byteLen > buffer.length) continue;
    const slice = buffer.subarray(startByte, startByte + byteLen).toString('utf8').trim();
    if (slice && startsWith(slice)) return slice;
  }
  return undefined;
}

/**
 * 신규 구조화 템플릿(`descriptionType: "DESCRIPTION"`)의 S3 HTML URL을 꺼낸다.
 * `OCR` 타입은 이미지 포스터의 부정확한 OCR 조각일 수 있어 제외한다.
 */
function extractStructuredDescriptionUrl(payload: string): string | undefined {
  const ref = /"descriptions":\[\{"descriptionType":"DESCRIPTION","url":"\$([0-9a-f]+)"/.exec(payload);
  if (ref) return readFlightTextRecord(payload, ref[1], (value) => DESCRIPTION_S3_PATTERN.test(value));
  const direct = /"descriptions":\[\{"descriptionType":"DESCRIPTION","url":"(https:[^"]+)"/.exec(payload);
  if (!direct) return undefined;
  return DESCRIPTION_S3_PATTERN.test(direct[1]) ? direct[1] : undefined;
}

/** `__next_f` 안에서 공고 본문(`htmlContent` 참조 또는 `div#wrap` HTML) 조각을 꺼낸다. */
function extractDetailHtml(payload: string): string | undefined {
  const ref = /"htmlContent":"\$([0-9a-f]+)"/.exec(payload);
  if (ref) {
    const referenced = readFlightTextRecord(payload, ref[1], (value) => value.startsWith('<'));
    if (referenced) return referenced;
  }
  const marker = '<div id="wrap">';
  const start = payload.indexOf(marker);
  if (start === -1) return undefined;
  const lineEnd = payload.indexOf('\n', start);
  const raw = lineEnd === -1 ? payload.slice(start) : payload.slice(start, lineEnd);
  return raw.trim() || undefined;
}

function normalizeText(value: string): string {
  return value.replaceAll('\u00a0', ' ').replace(/\s+/g, ' ').trim();
}

function extractTextBlocks($: cheerio.CheerioAPI, root: ReturnType<cheerio.CheerioAPI>): string[] {
  const blocks: string[] = [];
  for (const node of root.children()) {
    const tag = node.tagName?.toLowerCase();
    const el = $(node);
    if (tag === 'ul' || tag === 'ol') {
      const items: string[] = [];
      for (const [index, li] of el.children('li').toArray().entries()) {
        const text = normalizeText($(li).text());
        if (!text) continue;
        items.push(tag === 'ol' ? `${index + 1}. ${text}` : `- ${text}`);
      }
      if (items.length) blocks.push(items.join('\n'));
    } else if (tag === 'img') {
      const src = el.attr('src')?.trim() ?? '';
      if (/^https?:\/\//.test(src)) blocks.push(`![${el.attr('alt')?.trim() || '공고 이미지'}](${src})`);
    } else if (tag && /^h[1-6]$/.test(tag)) {
      const text = normalizeText(el.text());
      if (text) blocks.push(`### ${text}`);
    } else if (tag === 'table') {
      const rows = el.find('tr').toArray()
        .map((tr) => $(tr).children('th,td').toArray().map((cell) => normalizeText($(cell).text())).filter(Boolean).join(' | '))
        .filter(Boolean);
      if (rows.length) blocks.push(rows.join('\n'));
    } else {
      const nestedImages = el.find('img').toArray()
        .map((img) => {
          const src = $(img).attr('src')?.trim() ?? '';
          return /^https?:\/\//.test(src) ? `![${$(img).attr('alt')?.trim() || '공고 이미지'}](${src})` : '';
        })
        .filter(Boolean);
      const text = normalizeText(el.text());
      if (text) blocks.push(text);
      blocks.push(...nestedImages);
    }
  }
  return blocks;
}

function extractCellLines($: cheerio.CheerioAPI, container: ReturnType<cheerio.CheerioAPI>): string[] {
  const blocks = extractTextBlocks($, container);
  if (blocks.length) return blocks;
  const fallback = container.find('td').toArray()
    .map((td) => {
      const clone = $(td).clone();
      clone.find('p.heading').remove();
      return normalizeText(clone.text());
    })
    .filter(Boolean);
  return fallback;
}

/** 신규 잡코리아 구조화 S3 HTML(case1 `.ck-content`, case2 `dev-template-v2-root` 테이블형)을 Markdown으로 바꾼다. */
function formatStructuredDescription(s3Html: string): string {
  const $ = cheerio.load(s3Html);
  const sections: string[] = [];

  const introRoot = $('.description-wrap .ck-content').first();
  const intro = introRoot.length ? extractTextBlocks($, introRoot) : extractTextBlocks($, $('.description-wrap .description').first());
  if (intro.length) sections.push(intro.join('\n\n'));

  for (const content of $('.detailed-summary-content')) {
    const heading = normalizeText($(content).find('p.heading').first().text());
    if (heading) sections.push(`## ${heading}`);
    const rows = $(content).find('.recruitment tr.dev-custom-part, .recruitment > table > tbody > tr');
    if (rows.length) {
      for (const row of rows) {
        const position = normalizeText($(row).children('td.header').first().text());
        if (position) sections.push(`### ${position}`);
        const items = $(row).find('.recruitment-item');
        if (items.length) {
          for (const item of items) {
            const itemTitle = normalizeText($(item).children('p.recruitment-item-header').first().text());
            const ck = $(item).children('.ck-content').first();
            const body = ck.length ? extractTextBlocks($, ck) : extractCellLines($, $(item));
            if (itemTitle) sections.push(`#### ${itemTitle}`);
            if (body.length) sections.push(body.join('\n\n'));
          }
        }
      }
    } else {
      const ck = $(content).find('.ck-content').first();
      const body = ck.length ? extractTextBlocks($, ck) : extractCellLines($, $(content));
      if (body.length) sections.push(body.join('\n\n'));
    }
  }

  return sections.join('\n\n').trim();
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

/** 잡코리아 상세 페이지 HTML에서 제목·회사·마감일·본문(신규 구조화 S3 HTML 포함)을 뽑는다. */
export async function readJobKoreaJob(html: string, url: string, fetchBytes?: OriginalBytesFetcher): Promise<ReaderView> {
  const $ = cheerio.load(html);
  const ld = findJobPostingLdJson($);
  const payload = decodeNextFlightPayload(html);

  const parts: string[] = [];
  const deadline = /^\d{4}-\d{2}-\d{2}/.exec(ld?.validThrough ?? '')?.[0];
  if (deadline) parts.push(`마감 ${deadline}`);

  const descriptionUrl = extractStructuredDescriptionUrl(payload);
  if (descriptionUrl && fetchBytes) {
    try {
      const bytes = await fetchBytes(descriptionUrl);
      const s3Html = new TextDecoder('utf-8').decode(bytes);
      const structured = formatStructuredDescription(s3Html);
      if (structured) parts.push(structured);
    } catch (error) {
      if (!(error instanceof ReaderFailure)) throw error;
    }
  }

  if (parts.length <= (deadline ? 1 : 0)) {
    const detailHtml = extractDetailHtml(payload);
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
