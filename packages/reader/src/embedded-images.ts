/** 원문 Markdown의 Base64 이미지를 저장 전에 제거한다. 외부 이미지와 코드 예제는 그대로 둔다(ADR-0023). */
import { load } from 'cheerio';
import { fromMarkdown } from 'mdast-util-from-markdown';

type MarkdownNode = ReturnType<typeof fromMarkdown>['children'][number];
type Replacement = { start: number; end: number; text: string };

function isEmbedded(url: string) {
  return /^data:image\/[\w.+-]+(?:;[^,;]*)*;base64,/i.test(url.trim());
}

// 파서가 복원한 대체 텍스트가 새로운 HTML 태그나 Markdown 링크가 되지 않도록 한다.
function caption(text: string | null | undefined) {
  return (text ?? '').replace(/[\\<>[\]]/g, '\\$&');
}

function collectHtmlImages(html: string, source: string, offset: number, replacements: Replacement[]) {
  // Markdown이 인용·목록 접두사를 뺀 각 줄을 HTML로 파싱한다. 치환 위치만 원본 줄에 맞춘다.
  const lines = html.split('\n');
  let difference = offset;
  const offsets = source.split('\n').map((line, index) => {
    difference += line.length - lines[index].length;
    return difference;
  });
  const document = load(html, { sourceCodeLocationInfo: true }, false);
  for (const element of document('img, source')) {
    const location = element.sourceCodeLocation;
    if (!location) continue;
    if (isEmbedded(element.attribs.src ?? '')) {
      replacements.push({ start: offsets[location.startLine - 1] + location.startOffset,
        end: offsets[location.endLine - 1] + location.endOffset, text: caption(element.attribs.alt) });
    } else if (/data:image\//i.test(element.attribs.srcset ?? '')) {
      const attribute = (location as { attrs?: { srcset?: typeof location } }).attrs?.srcset;
      if (!attribute) continue;
      const sources = element.attribs.srcset.split(/,\s+(?=[^,\s])/).filter((url) => !isEmbedded(url));
      replacements.push({ start: offsets[attribute.startLine - 1] + attribute.startOffset,
        end: offsets[attribute.endLine - 1] + attribute.endOffset,
        text: sources.length ? 'srcset="' + sources.join(', ').replaceAll('&', '&amp;').replaceAll('"', '&quot;') + '"' : '' });
    }
  }
}

/** Markdown 전체를 다시 직렬화하지 않고 실제 이미지가 차지한 구간만 바꾼다. */
export function stripEmbeddedImages(markdown: string): string {
  if (!/data:image\//i.test(markdown)) return markdown;
  const nodes: MarkdownNode[] = [...fromMarkdown(markdown).children];
  const replacements: Replacement[] = [];
  const definitions = new Map<string, { start: number; embedded: boolean }>();
  const references = [];
  for (const node of nodes) {
    if ('children' in node) {
      for (const child of node.children) nodes.push(child);
    }
    const start = node.position?.start.offset;
    const end = node.position?.end.offset;
    if (start === undefined || end === undefined) continue;
    if (node.type === 'image' && isEmbedded(node.url)) {
      replacements.push({ start, end, text: caption(node.alt) });
    } else if (node.type === 'definition') {
      const embedded = isEmbedded(node.url);
      if (start < (definitions.get(node.identifier)?.start ?? Infinity)) definitions.set(node.identifier, { start, embedded });
      if (embedded) replacements.push({ start, end, text: '' });
    } else if (node.type === 'imageReference') {
      references.push({ start, end, identifier: node.identifier, text: caption(node.alt) });
    } else if (node.type === 'html' && /data:image\//i.test(node.value)) {
      collectHtmlImages(node.value, markdown.slice(start, end), start, replacements);
    }
  }
  for (const reference of references) {
    if (definitions.get(reference.identifier)?.embedded) replacements.push(reference);
  }
  if (!replacements.length) return markdown;
  let cursor = 0;
  const result = [];
  for (const { start, end, text } of replacements.sort((left, right) => left.start - right.start)) {
    result.push(markdown.slice(cursor, start), text);
    cursor = end;
  }
  const cleaned = (result.join('') + markdown.slice(cursor)).replace(/^(?:[ \t]*\r?\n)+/, '').trimEnd();
  // 빈 링크와 이미지 컨테이너만 남았다면 성공한 본문으로 취급하지 않는다.
  const visible = cleaned.replace(/<\/?(?:p|figure|picture|source|div|span|a|br|figcaption)\b[^>]*>/gi, '')
    .replace(/\[\]\([^)]*\)/g, '').replace(/^\s*>+\s*$/gm, '').trim();
  return visible ? cleaned : '';
}
