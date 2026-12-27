/** 공개 이벤트 목록에서 원문 식별자와 공지 상태를 보존한다. X의 로그인 화면은 수집하지 않는다. */
import { parseResetTime, resetTitle } from '../../notifications/codex-reset.ts';
import { logger } from '../../shared/logger.ts';
import type { HttpClient } from '../http-client.ts';
import { defineHandler } from './define-handler.ts';
import { toSummaryText } from './summary-text.ts';

const endpoint = 'https://codexresets.net/api/v1/';
type ResetStatus = {
  pendingAnnouncement: { id: string; timingText: string } | null;
  lastConfirmedReset: { id: string; kind: string; state: string } | null;
};

// 보조 조회에 실패해도 목록을 잃지 않는다. 진행 중인 예고를 단순 추측으로 완료 처리하지 않는다.
async function readStatus(httpClient: HttpClient) {
  try {
    const data = await httpClient<{ status: ResetStatus }>(endpoint + 'status');
    return data.status;
  } catch {
    logger.warn({ event: 'notification.source' }, 'Codex Reset 현재 상태 조회 실패');
    return undefined;
  }
}

/** 공지 시각과 초기화 목표 시각을 분리한다. 잘못된 목록은 수집 실패로 남긴다. */
export const codexResetHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    const { events } = await httpClient<{ events: Record<string, unknown>[] }>(endpoint + 'events');
    if (!Array.isArray(events)) throw new Error('Codex Reset 이벤트 목록이 없습니다.');
    const rows = events.map((event) => {
      const { id, sourceUrl, state, kind, sourceText, timingText, relatedPostIds, announcedAt } = event;
      if (typeof id !== 'string' || !/^\d{1,25}$/.test(id) || sourceUrl !== 'https://x.com/thsottiaux/status/' + id ||
        typeof announcedAt !== 'string' || !Number.isFinite(Date.parse(announcedAt)) ||
        typeof state !== 'string' || typeof kind !== 'string' || typeof sourceText !== 'string') {
        throw new Error('Codex Reset 공지 형식이 바뀌었습니다.');
      }
      const summary = toSummaryText(sourceText);
      const target = parseResetTime(timingText);
      const label = resetTitle(kind, state);
      const title = target && state === 'announced'
        ? label + ' · ' + target.toLocaleString('ko-KR', { timeZone: 'Asia/Seoul', month: 'numeric', day: 'numeric',
          hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }) + ' KST'
        : label + (summary ? ' · ' + summary.slice(0, 88) : '');
      return {
        externalId: id, url: sourceUrl, title, publishedAt: new Date(announcedAt),
        author: 'Tibo', summary, raw: event,
        extra: { kind, state, timingText: typeof timingText === 'string' ? timingText : '',
          relatedPostIds: Array.isArray(relatedPostIds) ? relatedPostIds.filter((item) => typeof item === 'string') : [] },
      };
    });
    const upcoming = rows.filter((row) => row.extra.kind === 'regular' && row.extra.state === 'announced'
      && (parseResetTime(row.extra.timingText)?.getTime() ?? 0) > Date.now());
    if (upcoming.length) {
      const status = await readStatus(httpClient);
      const pending = status?.pendingAnnouncement;
      const latest = status?.lastConfirmedReset;
      const active = upcoming.find((row) => row.externalId === pending?.id && row.extra.timingText === pending.timingText);
      if (active) Object.assign(active.extra, { active: true });
      // 연결 ID가 빠진 완료는 현재 예고가 비었고 두 응답의 완료 ID가 같고 후보가 하나일 때만 연결한다.
      if (pending === null && latest?.kind === 'regular' && latest.state === 'completed' && upcoming.length === 1) {
        const done = rows.find((row) => row.externalId === latest.id && row.extra.state === 'completed'
          && row.extra.kind === 'regular' && row.publishedAt > upcoming[0].publishedAt);
        if (done && !done.extra.relatedPostIds.length) done.extra.relatedPostIds.push(upcoming[0].externalId);
      }
    }
    return rows;
  },
});
