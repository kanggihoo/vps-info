/** 통합 달력은 기존 Feed API를 읽기 전용으로 사용한다. */
import { useEffect, useState } from 'react';
import type { EntryView, FeedSummary } from '@trendboda/api-types';
import { ApiError, apiClient } from '@/api-client';
import { feedViewOf } from '@/feed/feed-view';

const PAGE_SIZE = 200;
type Cursor = { id: string; before: number };

/** Feed별 최신 페이지를 병합하고 나머지 페이지와 오래된 개인 일정을 이어 받는다. */
export function useVacancies(feeds: FeedSummary[], savedIds: number[]) {
  const sources = feeds.filter(feed => feedViewOf(feed) === 'jobs' && feed.latestEntryId);
  const key = JSON.stringify(sources.map(feed => ({ id: feed.id, before: (feed.latestEntryId ?? 0) + 1 })));
  const [loaded, setLoaded] = useState<{ rows: EntryView[]; pending: Cursor[]; key: string }>();
  const [attempt, setAttempt] = useState(0);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [more, setMore] = useState(false);
  const saved = savedIds.join(',');
  useEffect(() => {
    const fresh = !loaded || loaded.key !== key;
    if (!fresh && !more) return;
    let cancelled = false;
    const available = JSON.parse(key) as Cursor[];
    const requests = fresh ? available : loaded.pending;
    const rows = new Map(fresh ? [] : loaded.rows.map(entry => [entry.id, entry]));
    const run = async () => {
      const pending: Cursor[] = [];
      for (let i = 0; i < requests.length; i += 4) {
        if (cancelled) return;
        await Promise.all(requests.slice(i, i + 4).map(async ({ id, before }) => {
          const page = await apiClient.listEntriesBefore(id, before, PAGE_SIZE);
          for (const entry of page) rows.set(entry.id, entry);
          if (page.length === PAGE_SIZE) pending.push({ id, before: page[0].id });
        }));
      }
      const missing = available.length === 0 ? [] : saved.split(',').map(Number).filter(id => id && !rows.has(id));
      for (const id of missing) {
        if (cancelled) return;
        try {
          const entry = await apiClient.getEntry(id);
          if (available.some(source => source.id === entry.feedId)) rows.set(entry.id, entry);
        } catch (error) {
          // 이전 기기나 다른 로컬 DB에서 사라진 공고 하나가 전체 달력을 가리지 않게 한다.
          if (!(error instanceof ApiError && error.status === 404)) throw error;
        }
      }
      if (!cancelled) {
        setLoaded({ rows: [...rows.values()], pending, key });
        setFailed(false);
        setBusy(false);
        setMore(false);
      }
    };
    run().catch(() => { if (!cancelled) { setFailed(true); setBusy(false); } });
    return () => { cancelled = true; };
  }, [attempt, key, loaded, more, saved]);
  return {
    rows: loaded?.rows, hasMore: Boolean(loaded?.pending.length), busy, failed,
    retry: () => { setFailed(false); setAttempt(value => value + 1); },
    loadMore: () => { setBusy(true); setMore(true); },
  };
}
