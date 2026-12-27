/** 목록, 미리보기, 펼친 글과 복사에 같은 표시용 제목과 요약을 쓴다. 저장된 Entry는 변경하지 않는다. */
import type { EntryView } from '@trendboda/api-types';

const seoulTime = new Intl.DateTimeFormat('ko-KR', {
  timeZone: 'Asia/Seoul', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
});

function resetDeadline(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,2} [A-Z][a-z]{2} \d{4}, \d{2}:\d{2} UTC$/.test(value)) return;
  const date = new Date(value.replace(',', '').replace(' UTC', ':00 GMT'));
  if (!Number.isFinite(date.getTime()) || date.getUTCDate() !== parseInt(value, 10)) return;
  return seoulTime.format(date).replace(/:(\d{2})$/, (_, minute: string) =>
    minute === '00' ? '시' : '시 ' + Number(minute) + '분') + '까지';
}

function resetHeading(entry: EntryView) {
  const { state, kind, timingText } = entry.extra ?? {};
  const day = entry.summary?.match(/^Day \d+\b/i)?.[0];
  const withDay = (label: string) => day ? label + ' · ' + day : label;
  if (kind === 'banked') {
    const sequence = entry.summary?.match(/\bBanked\s+\d+\/\d+\b/i)?.[0];
    const title = state === 'available' ? '초기화권 지급' : '초기화권 소식';
    return sequence ? title + ' · ' + sequence : withDay(title);
  }
  if (state === 'announced') {
    const deadline = resetDeadline(timingText);
    return deadline ? '초기화 예고 · ' + deadline : withDay('초기화 예고');
  }
  if (state === 'completed') return withDay('초기화 완료');
  if (state === 'rollout') return withDay('초기화 진행 중');
  return withDay('한도 관련 소식');
}

// 일부 과거 공지의 본문 뒤에 X 반응 수, 답글 작성 링크와 로그인 화면이 연달아 붙어 있다.
const footer = /\[[^\]]*\]\(https:\/\/x\.com\/compose\/post\?|\[[\d.,KM]+\]\(https:\/\/x\.com\/thsottiaux\/status\/\d+\)|##\s*Log in or sign up for X/i;
const attachment = /\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s)]+)/gi;
const media = /!\[[^\]]*\]\(https:\/\/pbs\.twimg\.com\/[^)]*\)|\[View media\]\(https:\/\/x\.com\/[^)]+\)/gi;

function resetSummary(value: string | null) {
  const links = new Map<string, string>();
  const text = (value ?? '').split(footer, 1)[0].replace(media, '')
    .replace(attachment, (_match, caption?: string, link?: string, plain?: string) => {
      const address = link ?? plain?.replace(/[.,!?]+$/, '');
      if (!address) return '';
      const url = URL.parse(address);
      if (!url || url.username || url.password) return '';
      // 링크 카드에 붙는 사이트 설명은 생략하고 첨부 제목과 실제 주소를 함께 보존한다.
      const preview = caption?.includes(' | ') ? caption.split(' | ', 1)[0] : undefined;
      links.set(url.href, preview || url.hostname);
      return preview ? '' : (caption ?? '');
    })
    .replace(/\s+Show more\s*$/i, '…').trim();
  const clipped = value?.length === 500 && text === value.trim();
  return { text: clipped ? text + '…' : text, links: Array.from(links, ([href, label]) => ({ href, label })) };
}

/** Codex Reset의 공지 분류와 시각은 API 메타데이터에서, 본문과 첨부 링크는 요약에서 읽는다. */
export function entryText(entry: EntryView, translated = true) {
  const summary = (translated ? entry.translatedSummary : null) ?? entry.summary;
  if (entry.feedId !== 'codex-reset') {
    return {
      title: (translated ? entry.translatedTitle : null) ?? entry.title,
      originalTitle: translated && entry.translatedTitle !== null ? entry.title : undefined,
      summary, source: undefined,
    };
  }
  const original = resetSummary(entry.summary);
  const text = summary === entry.summary ? original.text : resetSummary(summary).text;
  return {
    title: resetHeading(entry), originalTitle: undefined, summary: text || null,
    source: { url: entry.url, links: original.links },
  };
}
