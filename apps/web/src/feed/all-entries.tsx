/** 여러 Feed의 글을 First Seen 구간으로 탐색한다. 개별 Feed의 Read Cursor를 건드리지 않는다. */
import { useEffect, useState } from 'react';
import type { FeedSummary, FeedTitledEntryView } from '@trendboda/api-types';
import { apiClient } from '@/api-client';
import { Button } from '@/components/ui/button';
import { EntryPreview } from '@/entry/entry-preview';
import { EntryRow } from '@/entry/entry-row';
import type { EntrySelectionProps } from '@/entry/entry-selection';
import { ListHeader } from '@/list-header';
import { EmptyMessage, EntryListSkeleton, LoadError } from '@/load-states';
import { getFeedPresentation } from './feed-presentation.ts';

const WEEK = 7 * 86_400_000;

/** 검색어는 로컬에서 필터링하며 추가 조회한 구간에도 적용한다. */
export function AllEntries({ feeds, query, selectedEntryId, makeEntryHref, onSelectEntry }: EntrySelectionProps & { feeds: FeedSummary[]; query?: string }) {
  const [end] = useState(Date.now);
  const [limit, setLimit] = useState(50);
  const [weeks, setWeeks] = useState(1);
  const [retry, setRetry] = useState(0);
  const [loaded, setLoaded] = useState<{ weeks: number; rows: FeedTitledEntryView[] }>({ weeks: 0, rows: [] });
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (loaded.weeks >= weeks) return;
    let cancelled = false;
    const from = new Date(end - WEEK * weeks).toISOString();
    const to = new Date(end - WEEK * loaded.weeks).toISOString();
    async function fetchWeek() {
      const rows: FeedTitledEntryView[] = [];
      let afterId: number | undefined;
      do {
        const response = await apiClient.listRange(from, to, afterId);
        if (cancelled) return;
        rows.push(...response.entries);
        afterId = response.nextAfterId ?? undefined;
      } while (afterId);
      setLoaded({ weeks, rows: [...loaded.rows, ...rows.reverse()] });
      setFailed(false);
    }
    fetchWeek().catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [end, weeks, loaded, retry]);

  const term = query?.toLowerCase();
  const rows = term ? loaded.rows.filter(row => [row.title, row.translatedTitle, row.summary, row.translatedSummary, row.feedTitle, row.author]
    .some(text => text?.toLowerCase().includes(term))) : loaded.rows;
  return <div className="flex h-full flex-col">
    <EntryPreview entry={rows[0]} title={rows[0]?.feedTitle ?? ''} href={makeEntryHref} onOpen={entry => onSelectEntry({ entry })} />
    <ListHeader title={query ? '검색 결과' : '전체 글'} status={<span className="break-all">{query && '“' + query + '” · '}최근 {weeks * 7}일 · {rows.length}개</span>} />
    <div key={query} className="min-h-0 flex-1 overflow-auto p-2">
      {rows.slice(0, limit).map(entry => <EntryRow key={entry.id} entry={entry} feedTitle={entry.feedTitle}
        presentation={getFeedPresentation(entry.feedId, feeds.find(feed => feed.id === entry.feedId)?.group)}
        selected={selectedEntryId === entry.id} href={makeEntryHref(entry.id)} onSelect={item => onSelectEntry({ entry: item })} />)}
      {rows.length > limit && <Button variant="ghost" className="w-full" onClick={() => setLimit(limit + 50)}>글 50개 더 보기</Button>}
      {failed ? <LoadError message="글을 불러오지 못했습니다." onRetry={() => setRetry(retry + 1)} />
        : loaded.weeks !== weeks ? <EntryListSkeleton /> : <>
          {!rows.length && <EmptyMessage>이 기간에 표시할 글이 없습니다.</EmptyMessage>}
          <Button className="my-3 w-full" variant="outline" onClick={() => setWeeks(weeks + 1)}>이전 7일 더 보기</Button>
        </>}
    </div>
  </div>;
}
