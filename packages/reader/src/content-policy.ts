/** 원문 추출기와 수동 적재가 공유하는 본문 판정 기준(ADR-0024). */
import { fromMarkdown } from 'mdast-util-from-markdown';
import type { EntryContentPayload } from '@trendboda/api-types';

/** JSON 요청 전체의 UTF-8 바이트 상한. */
export const INGEST_BODY_LIMIT_BYTES = 2 * 1024 * 1024;

/** 링크의 표시 문구는 남기고 목적지와 Markdown 구문은 비교 대상에서 뺀다. */
export function visibleText(markdown: string): string {
  const stack = [...fromMarkdown(markdown).children].reverse();
  const words = [];
  while (stack.length) {
    const node = stack.pop()!;
    if ('children' in node) {
      for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
    } else if (node.type === 'text' || node.type === 'inlineCode' || node.type === 'code') {
      words.push(node.value);
    }
  }
  return words.join(' ').replace(/\s+/g, ' ').trim();
}

/** GeekNews의 RSS 발췌문이 실제 원문에 포함되는지 확인한다. */
export function matchesExcerpt(summary: string | null, markdown: string): boolean {
  const normalize = (text: string) => text.toLowerCase().replace(/[^가-힣a-z0-9]/g, '');
  const prefix = normalize(summary ?? '').slice(0, 30);
  return prefix.length >= 10 && normalize(visibleText(markdown)).includes(prefix);
}

const challenge = /^(?:just a moment\.{3}|attention required!\s*\|\s*cloudflare|enable javascript and cookies to continue|verify (?:that )?you are human|access denied)\s*$/im;

/** 정상 본문으로 잘못 저장될 수 있는 차단 안내를 판별한다. */
export function isChallenge(title: string | null, markdown: string): boolean {
  const first = markdown.slice(0, 500).replace(/^\s*(?:#{1,6}\s+)?/gm, '');
  return challenge.test(title ?? '') || challenge.test(first);
}

/** 단건 오류는 요청 전에 거르고 API에서도 동일하게 검사한다. */
export function contentError(payload: EntryContentPayload): string | undefined {
  if (!payload.markdown.trim()) return '이미지를 제외한 본문이 비어 있습니다.';
  if (Object.values(payload).some((field) => typeof field === 'string' && field.includes('\0'))) return '본문 또는 메타데이터에 NUL이 포함되어 있습니다.';
  if ([payload.title, payload.byline, payload.siteName].some((value) => value !== null && (!value.trim() || value.length > 2000))) {
    return '원문 메타데이터는 1~2000자여야 합니다.';
  }
  if (isChallenge(payload.title, payload.markdown)) return '원문 대신 차단 안내를 받았습니다.';
}
