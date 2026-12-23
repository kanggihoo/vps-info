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

function collectHtmlImages(html: string, offset: number, replacements: Replacement[]) {
  const document = load(html, { sourceCodeLocationInfo: true }, false);
  for (const image of document('img[src]')) {
    const location = image.sourceCodeLocation;
    if (location && isEmbedded(image.attribs.src)) {
      replacements.push({ start: offset + location.startOffset, end: offset + location.endOffset, text: caption(image.attribs.alt) });
    }
  }
}

/** Markdown 전체를 다시 직렬화하지 않고 실제 이미지가 차지한 구간만 바꾼다. */
export function stripEmbeddedImages(markdown: string): string {
  if (!/data:image\//i.test(markdown)) return markdown;
  const nodes: MarkdownNode[] = [...fromMarkdown(markdown).children];
  const replacements: Replacement[] = [];
  const embeddedDefinitions = new Set<string>();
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
    } else if (node.type === 'definition' && isEmbedded(node.url)) {
      embeddedDefinitions.add(node.identifier);
      replacements.push({ start, end, text: '' });
    } else if (node.type === 'imageReference') {
      references.push({ start, end, identifier: node.identifier, text: caption(node.alt) });
    } else if (node.type === 'html' && /data:image\//i.test(node.value)) {
      collectHtmlImages(markdown.slice(start, end), start, replacements);
    }
  }
  for (const reference of references) {
    if (embeddedDefinitions.has(reference.identifier)) replacements.push(reference);
  }
  if (!replacements.length) return markdown;
  let cursor = 0;
  const result = [];
  for (const { start, end, text } of replacements.sort((left, right) => left.start - right.start)) {
    result.push(markdown.slice(cursor, start), text);
    cursor = end;
  }
  return (result.join('') + markdown.slice(cursor)).trim();
}
