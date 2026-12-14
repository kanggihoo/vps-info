// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import type { EntryView } from '@trendboda/api-types';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError, apiClient } from '@/api-client';
import { EntryChangesProvider, useEntryChanges } from './entry-changes.tsx';

const entry: EntryView = {
  id: 7,
  feedId: 'hn-best',
  url: 'https://example.com/7',
  title: '제목',
  publishedAt: null,
  author: null,
  summary: '요약',
  extra: { company: '회사' },
  firstSeenAt: '2026-11-18T00:00:00.000Z',
  openedAt: null,
  contentStatus: null,
  bookmarkedAt: null,
  translatedTitle: null,
  translatedSummary: null,
};

function renderChanges() {
  return renderHook(() => useEntryChanges(), { wrapper: ({ children }: { children: ReactNode }) => <EntryChangesProvider>{children}</EntryChangesProvider> });
}

/** 호출한 쪽이 직접 끝낼 수 있는 Promise. */
function deferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => { resolve = resolvePromise; reject = rejectPromise; });
  return { promise, resolve, reject };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('useEntryChanges', () => {
  it('Provider 밖에서 쓰면 던진다', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderHook(() => useEntryChanges())).toThrow('EntryChangesProvider');
  });

  describe('toggleBookmark', () => {
    it('저장한 뒤에 반영하고, 다시 부르면 해제를 요청한다', async () => {
      const setBookmarked = vi.spyOn(apiClient, 'setBookmarked').mockResolvedValue(undefined);
      const { result } = renderChanges();

      let saved: boolean | undefined;
      await act(async () => { saved = await result.current.toggleBookmark(entry); });

      expect(saved).toBe(true);
      expect(setBookmarked).toHaveBeenLastCalledWith(7, true);
      expect(result.current.withChanges(entry).bookmarkedAt).toEqual(expect.any(String));

      await act(async () => { await result.current.toggleBookmark(entry); });

      expect(setBookmarked).toHaveBeenLastCalledWith(7, false);
      expect(result.current.withChanges(entry).bookmarkedAt).toBeNull();
    });

    it('저장에 실패하면 던지고 반영하지 않으며, 진행 중 표시도 풀린다', async () => {
      vi.spyOn(apiClient, 'setBookmarked').mockRejectedValue(new Error('network down'));
      const { result } = renderChanges();

      await act(async () => { await expect(result.current.toggleBookmark(entry)).rejects.toThrow('network down'); });

      expect(result.current.withChanges(entry).bookmarkedAt).toBeNull();
      expect(result.current.isPending(7, 'bookmark')).toBe(false);
    });

    it('같은 Entry의 저장이 진행 중이면 다시 요청하지 않고 false로 끝난다', async () => {
      const save = deferred<void>();
      const setBookmarked = vi.spyOn(apiClient, 'setBookmarked').mockReturnValue(save.promise);
      const { result } = renderChanges();

      let first!: Promise<boolean>;
      act(() => { first = result.current.toggleBookmark(entry); });
      expect(result.current.isPending(7, 'bookmark')).toBe(true);
      expect(result.current.isPending(8, 'bookmark')).toBe(false);

      let second: boolean | undefined;
      await act(async () => { second = await result.current.toggleBookmark(entry); });
      expect(second).toBe(false);
      expect(setBookmarked).toHaveBeenCalledTimes(1);

      await act(async () => { save.resolve(); await first; });
      expect(result.current.isPending(7, 'bookmark')).toBe(false);
      expect(result.current.withChanges(entry).bookmarkedAt).toEqual(expect.any(String));
    });
  });

  describe('markOpened', () => {
    it('바로 반영하고 서버에 한 번만 알린다', () => {
      const markOpened = vi.spyOn(apiClient, 'markOpened').mockResolvedValue(undefined);
      const { result } = renderChanges();

      act(() => { result.current.markOpened(entry); });
      act(() => { result.current.markOpened(entry); });

      expect(result.current.withChanges(entry).openedAt).toEqual(expect.any(String));
      expect(markOpened).toHaveBeenCalledExactlyOnceWith(7);
    });

    it('연 뒤에 서버가 새로 준 번역을 예전 값으로 가리지 않는다', () => {
      vi.spyOn(apiClient, 'markOpened').mockResolvedValue(undefined);
      const { result } = renderChanges();

      act(() => { result.current.markOpened(entry); });

      expect(result.current.withChanges({ ...entry, translatedTitle: '자동 번역' })).toMatchObject({ translatedTitle: '자동 번역', openedAt: expect.any(String) });
    });

    it('이미 연 Entry는 서버에 보내지 않는다', () => {
      const markOpened = vi.spyOn(apiClient, 'markOpened').mockResolvedValue(undefined);
      const { result } = renderChanges();

      act(() => { result.current.markOpened({ ...entry, openedAt: '2026-11-18T01:00:00.000Z' }); });

      expect(markOpened).not.toHaveBeenCalled();
    });

    it('서버 기록이 실패해도 화면 반영은 남기고 오류를 로그로 남긴다', async () => {
      vi.spyOn(apiClient, 'markOpened').mockRejectedValue(new Error('network down'));
      const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
      const { result } = renderChanges();

      act(() => { result.current.markOpened(entry); });

      await vi.waitFor(() => expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: 'network down' })));
      expect(result.current.withChanges(entry).openedAt).toEqual(expect.any(String));
    });
  });

  describe('translate', () => {
    it('번역을 저장하고 제목·요약에 반영한다', async () => {
      vi.spyOn(apiClient, 'translateEntry').mockResolvedValue({ translatedTitle: '번역 제목', translatedSummary: '번역 요약' });
      const { result } = renderChanges();

      let translated: boolean | undefined;
      await act(async () => { translated = await result.current.translate(entry); });

      expect(translated).toBe(true);
      expect(result.current.withChanges(entry)).toMatchObject({ translatedTitle: '번역 제목', translatedSummary: '번역 요약' });
    });

    it('진행 중에는 다시 요청하지 않고, 실패하면 이유를 담은 오류를 던지고 반영하지 않는다', async () => {
      const request = deferred<{ translatedTitle: string; translatedSummary: string | null }>();
      const translateEntry = vi.spyOn(apiClient, 'translateEntry').mockReturnValue(request.promise);
      const { result } = renderChanges();

      let first!: Promise<boolean>;
      act(() => { first = result.current.translate(entry); });
      expect(result.current.isPending(7, 'translation')).toBe(true);
      let second: boolean | undefined;
      await act(async () => { second = await result.current.translate(entry); });
      expect(second).toBe(false);
      expect(translateEntry).toHaveBeenCalledTimes(1);

      const failed = expect(first).rejects.toMatchObject({ reason: 'translation-quota' });
      await act(async () => { request.reject(new ApiError('quota', 456, 'translation-quota')); await failed; });
      expect(result.current.isPending(7, 'translation')).toBe(false);
      expect(result.current.withChanges(entry).translatedTitle).toBeNull();
    });
  });

  describe('applyDeadline', () => {
    it('기존 extra를 지키면서 마감일만 반영한다', () => {
      const { result } = renderChanges();

      act(() => { result.current.applyDeadline(entry, '2026-12-31'); });

      expect(result.current.withChanges(entry).extra).toEqual({ company: '회사', deadline: '2026-12-31' });
    });

    it('앞서 반영한 다른 변경(Bookmark 등)을 지우지 않는다', async () => {
      vi.spyOn(apiClient, 'setBookmarked').mockResolvedValue(undefined);
      const { result } = renderChanges();

      await act(async () => { await result.current.toggleBookmark(entry); });
      act(() => { result.current.applyDeadline(entry, '2026-12-31'); });

      expect(result.current.withChanges(entry)).toMatchObject({ bookmarkedAt: expect.any(String), extra: { deadline: '2026-12-31' } });
    });
  });
});
