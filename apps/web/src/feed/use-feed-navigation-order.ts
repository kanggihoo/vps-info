/** 공통 배치를 불러오고, 이동 완료 시 저장한다. 실패하면 직전 저장값으로 복구한다(ADR-0016). */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { FeedNavigationOrder } from '@trendboda/api-types';
import { ApiError, apiClient } from '@/api-client';

/** 조회 실패 재시도와 저장 상태를 사이드바·첫 화면 선택에 제공한다. */
export function useFeedNavigationOrder() {
  const [order, setOrder] = useState<FeedNavigationOrder>();
  const [message, setMessage] = useState('');
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const lastSavedRef = useRef<FeedNavigationOrder | undefined>(undefined);
  const retryOrderRef = useRef<FeedNavigationOrder | undefined>(undefined);
  const version = useRef(0);
  const reload = useCallback(() => {
    // Feed를 지우면 진행 중인 요청과 실패한 저장이 삭제 전 순서를 되살리지 못하게 한다.
    const request = ++version.current;
    retryOrderRef.current = undefined;
    return apiClient.getFeedNavigationOrder().then((loaded) => {
      if (request !== version.current) return;
      lastSavedRef.current = loaded;
      retryOrderRef.current = undefined;
      setOrder(loaded);
      setFailed(false);
      setMessage('');
    }).catch(() => {
      if (request !== version.current) return;
      setFailed(true);
      setMessage('Feed 순서를 불러오지 못했습니다.');
    }).finally(() => {
      if (request !== version.current) return;
      savingRef.current = false;
      setSaving(false);
    });
  }, []);
  useEffect(() => { void reload(); }, [reload]);

  const save = useCallback(async (next: FeedNavigationOrder) => {
    if (savingRef.current) return;
    const request = ++version.current;
    const previous = lastSavedRef.current;
    savingRef.current = true;
    setSaving(true);
    setFailed(false);
    setOrder(next);
    setMessage('순서를 저장하는 중입니다.');
    try {
      const saved = await apiClient.saveFeedNavigationOrder(next);
      if (request !== version.current) return;
      lastSavedRef.current = saved;
      retryOrderRef.current = undefined;
      setOrder(saved);
      setMessage('순서를 저장했습니다.');
    } catch (error) {
      if (request !== version.current) return;
      setOrder(previous);
      setFailed(true);
      retryOrderRef.current = error instanceof ApiError && error.status === 409 ? undefined : next;
      setMessage(error instanceof ApiError && error.status === 409
        ? 'Feed 목록이 바뀌었습니다. 목록을 다시 불러오세요.'
        : '순서를 저장하지 못해 이전 순서로 되돌렸습니다.');
    } finally {
      if (request === version.current) {
        savingRef.current = false;
        setSaving(false);
      }
    }
  }, []);
  const retry = () => {
    if (savingRef.current) return;
    if (retryOrderRef.current) void save(retryOrderRef.current);
    else void reload();
  };
  return { order, saving, failed, message, save, retry, reload };
}
