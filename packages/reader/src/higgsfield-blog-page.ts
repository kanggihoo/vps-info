/**
 * Higgsfield 커뮤니티 블로그 글(`/@<user>/blogs/<slug>`)을 Markdown으로 바꾼다. 결과는 저장하지 않는다.
 *
 * 개별 글 HTML에는 본문이 직접 그려져 있지 않고 TanStack Router 직렬화 데이터에 `contentUrl`(Lexical-Yjs `.bin`)이 들어 있다.
 * `.bin`을 받아 `yjs`로 복원한 뒤 GFM Markdown과 `<video>` 태그로 변환한다.
 */
import * as cheerio from 'cheerio';
import * as Y from 'yjs';
import type { ReaderView } from '@trendboda/api-types';
import { type OriginalBytesFetcher, ReaderFailure } from './original-page.ts';

const HIGGSFIELD_ORIGIN = 'https://higgsfield.ai';

/** Lexical 텍스트 포맷 비트마스크(`@lexical/text`). */
const FORMAT_BOLD = 1;
const FORMAT_ITALIC = 2;
const FORMAT_STRIKETHROUGH = 4;
const FORMAT_CODE = 16;

/** `blog-tabbed-prompt-results`의 탭 JSON 중 쓰는 필드. */
type TabbedPromptTab = {
  label?: string;
  sections?: Array<{
    text?: string;
    prompt?: string;
    results?: Array<{
      alt?: string;
      media?: { mediaKind?: string; url?: string; filename?: string | null };
    }>;
  }>;
};

/** Higgsfield 커뮤니티 블로그 글 주소인지. */
export function isHiggsfieldBlogUrl(url: string): boolean {
  return /^https:\/\/higgsfield\.ai\/(?:[a-z]{2}\/)?@[^/]+\/blogs\/[^/?#]+/.test(url);
}

/** JS 문자열 리터럴(따옴표 안쪽 내용)을 실제 문자열로 푼다. */
function decodeJsStringLiteral(encoded: string): string {
  try {
    return JSON.parse(`"${encoded}"`) as string;
  } catch {
    return encoded;
  }
}

/** http(s) 주소만 허용한다. 상대 경로는 `HIGGSFIELD_ORIGIN` 기준으로 푼다. */
function toHttpUrl(value: string | null | undefined): string | undefined {
  if (!value?.trim()) return undefined;
  try {
    const parsed = new URL(value.trim(), HIGGSFIELD_ORIGIN);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** HTML 속성에 넣을 URL의 특수문자를 이스케이프한다. */
function escapeHtmlAttribute(value: string): string {
  return value.replaceAll('&', '&amp;').replaceAll('"', '&quot;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** 동영상 블록을 `<video>` 플레이어와 직접 열기 링크로 렌더링한다. */
function renderVideoMarkdown(url: string, caption?: string | null): string {
  const safeUrl = toHttpUrl(url);
  if (!safeUrl) return '';
  const parts = [`<video controls preload="metadata" src="${escapeHtmlAttribute(safeUrl)}"></video>`];
  if (caption?.trim()) parts.push(`*${caption.trim()}*`);
  parts.push(`[동영상 직접 열기](${safeUrl})`);
  return parts.join('\n\n');
}

/** 이미지 블록을 Markdown 이미지와 선택 캡션으로 렌더링한다. */
function renderImageMarkdown(url: string, alt?: string | null, caption?: string | null): string {
  const safeUrl = toHttpUrl(url);
  if (!safeUrl) return '';
  const label = (alt ?? caption ?? '').replaceAll('[', '\\[').replaceAll(']', '\\]').trim();
  const parts = [`![${label}](${safeUrl})`];
  if (caption?.trim() && caption.trim() !== alt?.trim()) parts.push(`*${caption.trim()}*`);
  return parts.join('\n\n');
}

/** Lexical 텍스트 포맷 비트마스크를 인라인 Markdown으로 감싼다. */
function applyTextFormat(text: string, format: number): string {
  if (!text) return '';
  const leading = /^\s*/.exec(text)?.[0] ?? '';
  const trailing = /\s*$/.exec(text)?.[0] ?? '';
  const core = text.slice(leading.length, text.length - trailing.length);
  if (!core) return text;
  let formatted = core;
  if (format & FORMAT_CODE) formatted = `\`${formatted.replaceAll('`', '\\`')}\``;
  else {
    if (format & FORMAT_BOLD) formatted = `**${formatted}**`;
    if (format & FORMAT_ITALIC) formatted = `*${formatted}*`;
    if (format & FORMAT_STRIKETHROUGH) formatted = `~~${formatted}~~`;
  }
  return `${leading}${formatted}${trailing}`;
}

/** `Y.XmlText` 안의 인라인 조각(텍스트·포맷·링크·줄바꿈)을 Markdown 한 줄로 합친다. */
function renderInlineXmlText(node: Y.XmlText): string {
  const attrs = node.getAttributes() as Record<string, unknown>;
  const nodeType = typeof attrs.__type === 'string' ? attrs.__type : '';
  const pieces: string[] = [];
  let currentFormat = 0;

  for (const op of node.toDelta() as Array<{ insert?: unknown }>) {
    const inserted = op.insert;
    if (typeof inserted === 'string') {
      pieces.push(applyTextFormat(inserted, currentFormat));
      currentFormat = 0;
    } else if (inserted instanceof Y.XmlText) {
      pieces.push(renderInlineXmlText(inserted));
    } else if (inserted && typeof inserted === 'object') {
      const marker = inserted as Record<string, unknown>;
      if (marker.__type === 'linebreak') {
        pieces.push('\n');
      } else if (marker.__type === 'text' && typeof marker.__format === 'number') {
        currentFormat = marker.__format;
      }
    }
  }

  const content = pieces.join('');
  if (nodeType === 'link') {
    const linkUrl = toHttpUrl(typeof attrs.__url === 'string' ? attrs.__url : undefined);
    const trimmed = content.trim();
    if (linkUrl && trimmed) return `[${trimmed}](${linkUrl})`;
  }
  return content;
}

/** 여러 줄 텍스트를 Markdown 인용구(`> `)로 바꾼다. */
function toBlockquote(text: string): string {
  return text
    .split('\n')
    .map((line) => (line.trim() ? `> ${line}` : '>'))
    .join('\n');
}

/** `Y.XmlText`의 직계 자식 중 `Y.XmlText` 노드만 꺼낸다. */
function childXmlTexts(node: Y.XmlText): Y.XmlText[] {
  return (node.toDelta() as Array<{ insert?: unknown }>)
    .map((op) => op.insert)
    .filter((inserted): inserted is Y.XmlText => inserted instanceof Y.XmlText);
}

/** `Y.XmlText` 테이블 노드를 GFM 표로 변환한다. */
function renderTableMarkdown(tableNode: Y.XmlText): string {
  const rows = childXmlTexts(tableNode)
    .filter((row) => row.getAttributes().__type === 'tablerow')
    .map((row) =>
      childXmlTexts(row)
        .filter((cell) => cell.getAttributes().__type === 'tablecell')
        .map((cell) =>
          childXmlTexts(cell)
            .map((paragraph) => renderInlineXmlText(paragraph).trim())
            .filter(Boolean)
            .join(' ')
            .replaceAll('|', '\\|')
            .replace(/\s+/g, ' '),
        ),
    )
    .filter((cells) => cells.length > 0);
  if (rows.length === 0) return '';

  const columnCount = Math.max(...rows.map((row) => row.length));
  const normalize = (row: string[]) => Array.from({ length: columnCount }, (_, index) => row[index] ?? '');
  const header = normalize(rows[0]);
  const separator = Array.from({ length: columnCount }, () => '---');
  const body = rows.slice(1).map(normalize);
  return [`| ${header.join(' | ')} |`, `| ${separator.join(' | ')} |`, ...body.map((row) => `| ${row.join(' | ')} |`)].join('\n');
}

/** `Y.XmlElement` 커스텀 블록(이미지·동영상·파일·프롬프트·탭 결과·CTA)을 Markdown으로 변환한다. */
function renderXmlElementBlock(node: Y.XmlElement): string {
  const attrs = node.getAttributes() as Record<string, unknown>;
  const nodeType = typeof attrs.__type === 'string' ? attrs.__type : '';

  if (nodeType === 'horizontalrule') return '---';

  if (nodeType === 'asset-embed') {
    const url = typeof attrs.__url === 'string' ? attrs.__url : undefined;
    if (!url) return '';
    const fileKind = typeof attrs.__fileKind === 'string' ? attrs.__fileKind : undefined;
    const mediaKind = typeof attrs.__mediaKind === 'string' ? attrs.__mediaKind : undefined;
    const filename = typeof attrs.__filename === 'string' ? attrs.__filename : undefined;
    const description = typeof attrs.__description === 'string' ? attrs.__description : undefined;
    if (fileKind === 'video' || mediaKind === 'video') return renderVideoMarkdown(url, description);
    if (fileKind === 'image' || mediaKind === 'image') return renderImageMarkdown(url, filename, description);
    const safeUrl = toHttpUrl(url);
    return safeUrl ? `[${filename?.trim() || safeUrl}](${safeUrl})` : '';
  }

  if (nodeType === 'blog-prompt') {
    const prompt = typeof attrs.__prompt === 'string' ? attrs.__prompt.trim() : '';
    return prompt ? `\`\`\`text\n${prompt}\n\`\`\`` : '';
  }

  if (nodeType === 'blog-tabbed-prompt-results') {
    const title = typeof attrs.__title === 'string' ? attrs.__title.trim() : '';
    let tabs: TabbedPromptTab[] = [];
    if (typeof attrs.__tabsJson === 'string') {
      try {
        tabs = JSON.parse(attrs.__tabsJson) as TabbedPromptTab[];
      } catch {
        tabs = [];
      }
    }
    const blocks: string[] = [];
    if (title) blocks.push(`### ${title}`);
    for (const tab of tabs) {
      if (tab.label?.trim()) blocks.push(`#### ${tab.label.trim()}`);
      for (const section of tab.sections ?? []) {
        if (section.text?.trim()) blocks.push(section.text.trim());
        for (const result of section.results ?? []) {
          const mediaUrl = result.media?.url;
          if (!mediaUrl) continue;
          if (result.media?.mediaKind === 'video') blocks.push(renderVideoMarkdown(mediaUrl, result.alt));
          else blocks.push(renderImageMarkdown(mediaUrl, result.alt ?? result.media?.filename));
        }
        if (section.prompt?.trim()) blocks.push(`\`\`\`text\n${section.prompt.trim()}\n\`\`\``);
      }
    }
    return blocks.filter(Boolean).join('\n\n');
  }

  if (nodeType === 'blog-cta') {
    const text = typeof attrs.__text === 'string' ? attrs.__text.trim() : '';
    const label = typeof attrs.__label === 'string' ? attrs.__label.trim() : '';
    const href = toHttpUrl(typeof attrs.__href === 'string' ? attrs.__href : undefined);
    const link = label && href ? `[${label}](${href})` : label || href || '';
    const line = [text, link].filter(Boolean).join(' — ');
    return line ? toBlockquote(line) : '';
  }

  return '';
}

/** 최상위 `Y.XmlText` 블록(문단·제목·인용·콜아웃·목록·표·코드)을 Markdown으로 변환한다. */
function renderXmlTextBlock(node: Y.XmlText): string {
  const attrs = node.getAttributes() as Record<string, unknown>;
  const nodeType = typeof attrs.__type === 'string' ? attrs.__type : 'paragraph';

  if (nodeType === 'heading') {
    const tag = typeof attrs.__tag === 'string' ? attrs.__tag : 'h2';
    const level = Math.min(6, Math.max(1, Number(tag.replace(/^h/i, '')) || 2));
    const text = renderInlineXmlText(node).trim();
    return text ? `${'#'.repeat(level)} ${text}` : '';
  }

  if (nodeType === 'quote') {
    const text = renderInlineXmlText(node).trim();
    return text ? toBlockquote(text) : '';
  }

  if (nodeType === 'callout') {
    const emoji = typeof attrs.__emoji === 'string' ? attrs.__emoji.trim() : '';
    const paragraphs = childXmlTexts(node)
      .map((child) => renderInlineXmlText(child).trim())
      .filter(Boolean);
    const body = paragraphs.length > 0 ? paragraphs.join('\n\n') : renderInlineXmlText(node).trim();
    if (!body) return '';
    return toBlockquote(emoji ? `${emoji} ${body}` : body);
  }

  if (nodeType === 'list') {
    const ordered = attrs.__tag === 'ol' || attrs.__listType === 'number';
    const start = typeof attrs.__start === 'number' ? attrs.__start : 1;
    return childXmlTexts(node)
      .map((item, index) => {
        const text = renderInlineXmlText(item).trim();
        if (!text) return '';
        return ordered ? `${start + index}. ${text}` : `- ${text}`;
      })
      .filter(Boolean)
      .join('\n');
  }

  if (nodeType === 'table') return renderTableMarkdown(node);

  if (nodeType === 'code') {
    const language = typeof attrs.__language === 'string' ? attrs.__language.trim() : '';
    const text = renderInlineXmlText(node).trim();
    return text ? `\`\`\`${language}\n${text}\n\`\`\`` : '';
  }

  return renderInlineXmlText(node).trim();
}

/**
 * Higgsfield 블로그의 Lexical-Yjs `.bin` 바이너리를 Markdown 문자열로 변환한다.
 *
 * @param bytes - `contentUrl`에서 받은 `.bin` 바이트 배열.
 */
export function decodeHiggsfieldBinToMarkdown(bytes: Uint8Array): string {
  const doc = new Y.Doc();
  Y.applyUpdate(doc, bytes);
  const root = doc.getXmlFragment('root');
  const blocks: string[] = [];

  for (const child of root.toArray()) {
    if (child instanceof Y.XmlText) {
      const block = renderXmlTextBlock(child);
      if (block) blocks.push(block);
    } else if (child instanceof Y.XmlElement) {
      const block = renderXmlElementBlock(child);
      if (block) blocks.push(block);
    }
  }

  return blocks.join('\n\n').trim();
}

/**
 * Higgsfield 개별 글 HTML에서 제목·작성자·본문 `.bin` 주소를 뽑는다.
 */
export function extractHiggsfieldBlogMeta(html: string): { title: string | null; byline: string | null; contentUrl: string | undefined } {
  const $ = cheerio.load(html);
  const scriptText = $('script')
    .map((_, element) => $(element).text())
    .get()
    .find((text) => text.includes('contentUrl:"https://'));

  const contentUrlMatch = scriptText ? /contentUrl:"((?:\\.|[^"\\])*)"/.exec(scriptText) : null;
  const contentUrl = contentUrlMatch ? toHttpUrl(decodeJsStringLiteral(contentUrlMatch[1])) : undefined;

  const titleMatch = scriptText ? /(?:^|[,{])title:"((?:\\.|[^"\\])*)"/.exec(scriptText) : null;
  const authorMatch = scriptText ? /username:"((?:\\.|[^"\\])*)"/.exec(scriptText) : null;
  const ogTitle = $('meta[property="og:title"]').attr('content')?.trim() || $('title').text().trim() || null;

  return {
    title: titleMatch ? decodeJsStringLiteral(titleMatch[1]).trim() || ogTitle : ogTitle,
    byline: authorMatch ? decodeJsStringLiteral(authorMatch[1]).trim() || null : null,
    contentUrl,
  };
}

/**
 * Higgsfield 블로그 글 HTML에서 `.bin` 주소를 찾아 받아 온 뒤 Markdown으로 돌려준다.
 *
 * @throws {ReaderFailure} `.bin` 주소가 없거나 디코딩한 본문이 비었을 때(`empty`)
 */
export async function readHiggsfieldBlog(html: string, fetchBytes: OriginalBytesFetcher): Promise<ReaderView> {
  const meta = extractHiggsfieldBlogMeta(html);
  if (!meta.contentUrl) throw new ReaderFailure('empty', 'Higgsfield 블로그 본문 주소를 찾지 못했습니다');

  const bytes = await fetchBytes(meta.contentUrl);
  let markdown: string;
  try {
    markdown = decodeHiggsfieldBinToMarkdown(bytes);
  } catch {
    throw new ReaderFailure('empty', 'Higgsfield 블로그 본문을 해석하지 못했습니다');
  }
  if (!markdown) throw new ReaderFailure('empty', 'Higgsfield 블로그 본문이 비어 있습니다');

  return {
    title: meta.title,
    markdown,
    siteName: 'Higgsfield',
    byline: meta.byline,
  };
}
