/** Ranked Feed의 순위표를 받고, 사용자가 본 것을 서버에 기록한다(ADR-0022). 비교표, 축 나란히의 칸, 모아 보기의 카드가 함께 쓴다. */
import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import type { FeedSummary, RankSnapshotView } from '@trendboda/api-types';
import { apiClient } from './api-client.ts';

/** 순위표를 받는다. 수집이 끝나면 다시 받는다. Feed가 바뀌면 `key`로 새로 만들어야 한다. */
export function useRankSnapshot(feed: FeedSummary) {
  const [snapshot, setSnapshot] = useState<RankSnapshotView | undefined>();
  const [loadFailed, setLoadFailed] = useState(false);

  const load = useCallback(() => {
    apiClient
      .getRankSnapshot(feed.id)
      .then((result) => { setSnapshot(result); setLoadFailed(false); })
      .catch((error: unknown) => {
        console.error(error);
        setLoadFailed(true);
      });
  }, [feed.id]);

  // 수집이 끝나면 nextRunAt이 바뀌므로, Feed 목록 갱신으로 새 Snapshot이 생긴 것을 알고 다시 받는다.
  useEffect(load, [load, feed.nextRunAt]);

  return { snapshot, loadFailed, retry: () => { setLoadFailed(false); load(); } };
}

/**
 * 비교표가 화면에 보이면 그 Snapshot을 본 것으로 기록한다.
 * 브라우저 탭이 가려져 있으면 기다렸다가 돌아왔을 때 기록한다. 밤새 열어 둔 탭이 보지 않은 순위표를 본 것으로 만들지 않기 위해서다.
 *
 * @param visible - 비교표가 펼친 Entry에 완전히 덮이지 않고 보이는지
 * @param onRecorded - 기록한 뒤 부른다(Feed 목록의 새것 점 갱신용)
 */
export function useRankViewRecorder(feedId: string, snapshotId: number | null | undefined, visible: boolean, onRecorded: () => void): void {
  const notifyRecorded = useEffectEvent(onRecorded);
  useEffect(() => {
    if (!snapshotId || !visible) return;
    const record = () => {
      if (document.visibilityState !== 'visible') return;
      apiClient.recordRankView(feedId, snapshotId).then(() => notifyRecorded()).catch(console.error);
    };
    record();
    document.addEventListener('visibilitychange', record);
    return () => document.removeEventListener('visibilitychange', record);
  }, [feedId, snapshotId, visible]);
}
