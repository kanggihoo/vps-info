// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { FeedSummary, RankedEntryView, RankSnapshotView } from '@trendboda/api-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '@/api-client';
import { EntryChangesProvider } from '@/entry/entry-changes';
import { RankTable } from './rank-table.tsx';
import { makeEntry, makeRankedEntry as makeComparedEntry, makeSnapshot } from '@/test-fixtures';

const feed: FeedSummary = {
  id: 'hn-best',
  title: 'Hacker News Best',
  kind: 'ranked',
  group: null,
  unreadCount: 0,
  rankSnapshotNewCount: 0,
  readCursorEntryId: null,
  latestEntryId: 2,
  consecutiveFailures: 0,
  nextRunAt: '2026-11-18T03:00:00.000Z',
};

function makeRankedEntry(id: number, rank: number, title: string): RankedEntryView {
  return {
    id,
    feedId: feed.id,
    url: `https://example.com/${id}`,
    title,
    publishedAt: null,
    author: null,
    summary: null,
    extra: null,
    firstSeenAt: '2026-11-18T00:00:00.000Z',
    openedAt: null,
    contentStatus: null,
    bookmarkedAt: null,
    translatedTitle: null,
    translatedSummary: null,
    rank,
    metrics: null,
    previousRank: null,
    previousMetrics: null,
    movement: 'new',
  };
}

const snapshot: RankSnapshotView = {
  snapshotId: 1,
  takenAt: '2026-11-18T01:00:00.000Z',
  previousTakenAt: null,
  previousViewedAt: null,
  entries: [makeRankedEntry(1, 1, '첫 번째 글'), makeRankedEntry(2, 2, '두 번째 글')],
  droppedEntries: [],
};

function tableElement(props: Partial<Parameters<typeof RankTable>[0]> = {}) {
  return (
    <EntryChangesProvider>
      <RankTable
        feed={feed}
        makeOptionsHref={({ show, sort }) => `#show=${show ?? ''}&sort=${sort ?? ''}`}
        visible
        onViewRecorded={() => {}}
        selectedEntryId={undefined}
        makeEntryHref={(entryId) => `#${entryId}`}
        onSelectEntry={() => {}}
        onResolveSelection={() => {}}
        {...props}
      />
    </EntryChangesProvider>
  );
}

const renderTable = (props?: Parameters<typeof tableElement>[0]) => render(tableElement(props));

beforeEach(() => {
  vi.spyOn(apiClient, 'recordRankView').mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('RankTable', () => {
  it('Snapshot를 받기 전에는 불러오는 중 표시를 보이고, 받으면 순위순으로 보여 준다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(snapshot);
    renderTable();

    expect(screen.getByLabelText('불러오는 중')).toBeTruthy();
    await screen.findByText('첫 번째 글');
    expect(screen.getByText('두 번째 글')).toBeTruthy();
    expect(screen.queryByLabelText('불러오는 중')).toBeNull();
  });

  it('요청이 실패하면 오류와 다시 시도 버튼을 보이고, 다시 시도해서 성공하면 오류를 지우고 순위표를 보여 준다', async () => {
    const getRankSnapshot = vi
      .spyOn(apiClient, 'getRankSnapshot')
      .mockRejectedValueOnce(new Error('network down'))
      .mockResolvedValueOnce(snapshot);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderTable();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('순위표를 불러오지 못했습니다.');
    expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: 'network down' }));

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await screen.findByText('첫 번째 글');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(getRankSnapshot).toHaveBeenCalledTimes(2);
    expect(getRankSnapshot).toHaveBeenLastCalledWith(feed.id);
  });

  it('수집이 끝나 다음 수집 시각이 바뀌면 순위표를 다시 받는다', async () => {
    const getRankSnapshot = vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(snapshot);
    const { rerender } = renderTable();
    await screen.findByText('첫 번째 글');
    getRankSnapshot.mockResolvedValue({ ...snapshot, snapshotId: 2, entries: [makeRankedEntry(3, 1, '새로 오른 글')] });

    rerender(tableElement({ feed: { ...feed, nextRunAt: '2026-11-18T09:00:00.000Z' } }));

    expect(await screen.findByText('새로 오른 글')).toBeTruthy();
    expect(getRankSnapshot).toHaveBeenCalledTimes(2);
  });

  it('다시 시도도 실패하면 오류를 계속 보여 준다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockRejectedValue(new Error('still down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderTable();

    await screen.findByRole('alert');
    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(apiClient.getRankSnapshot).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole('alert')).textContent).toContain('순위표를 불러오지 못했습니다.');
  });
});

describe('RankTable 비교', () => {
  const compared = makeSnapshot(
    [
      makeComparedEntry(1, 1, { metrics: { score: 1200, commentCount: 30 }, previousMetrics: { score: 1000 } }),
      makeComparedEntry(2, 2, { movement: 'new', previousRank: null, extra: { score: 1 }, metrics: { score: 900, commentCount: 80 } }),
      makeComparedEntry(3, 3, { previousRank: 71, metrics: { score: 300, commentCount: 5 }, previousMetrics: { score: 290 } }),
      makeComparedEntry(4, 4, { movement: 'reentered', previousRank: null, metrics: { score: 200 } }),
    ],
    { droppedEntries: [{ ...makeEntry(9), title: '빠진 글', previousRank: 8 }] },
  );
  const listTitles = () => screen.getAllByRole('link', { name: /^글 \d/ }).map((link) => link.textContent);

  it('변동과 수치의 변화를 줄마다 보이고, 크게 움직인 줄에는 예전 순위를 적는다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(compared);
    renderTable();
    await screen.findByText('글 1');

    expect(screen.getByText(/에 본 순위와 비교/)).toBeTruthy();
    expect(screen.getByText('71위에서')).toBeTruthy();
    expect(screen.getAllByText('재진입')).toHaveLength(2); // 줄의 배지와 필터
    expect(screen.getAllByText('+200').length).toBeGreaterThan(0);
    expect(screen.getByText('댓글')).toBeTruthy();
    expect(screen.queryByText('언어')).toBeNull();
  });

  it('필터와 정렬은 주소로 바꾸고, 다시 누르면 푸는 주소가 된다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(compared);
    renderTable({ options: { show: 'new', sort: 'metric' } });
    await screen.findByText('글 2');

    expect(listTitles()).toEqual(['글 2']);
    const filters = screen.getByRole('group', { name: '변동으로 거르기' });
    const hrefs = [...filters.querySelectorAll('a')].map((link) => [link.textContent, link.getAttribute('href')]);
    expect(hrefs).toEqual([
      ['NEW1', '#show=&sort=metric'],
      ['오름1', '#show=up&sort=metric'],
      ['그대로1', '#show=same&sort=metric'],
      ['재진입1', '#show=reentered&sort=metric'],
      ['빠짐1', '#show=dropped&sort=metric'],
    ]);
    expect(screen.getByRole('link', { name: /점수/ }).getAttribute('href')).toBe('#show=new&sort=');
    expect(screen.getByRole('link', { name: '댓글' }).getAttribute('href')).toBe('#show=new&sort=comments');
  });

  it('빠짐을 고르면 빠진 Entry를 예전 순위와 함께 보인다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(compared);
    renderTable({ options: { show: 'dropped' } });

    const row = (await screen.findByText('빠진 글')).closest('li');
    expect(row?.textContent).toContain('8위');
    expect(row?.textContent).toContain('지난번');
  });

  it('조건에 맞는 줄이 없으면 조건을 풀라고 안내한다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(compared);
    renderTable({ options: { show: 'down' } });

    expect(await screen.findByText(/이 조건에 맞는 줄이 없습니다/)).toBeTruthy();
  });

  it('거의 모두 NEW면 줄마다 배지를 달지 않고 위에 한 번만 알린다', async () => {
    const entries = Array.from({ length: 10 }, (_, index) => makeComparedEntry(index + 1, index + 1, index < 9 ? { movement: 'new', previousRank: null } : {}));
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(makeSnapshot(entries));
    renderTable();

    expect((await screen.findByText(/새로 들어왔습니다/)).textContent).toContain('10개 중 9개가');
    expect(screen.getByText('글 10').closest('li')?.textContent).toContain('그대로');
  });

  it('아직 순위표가 없으면 다음 수집 시각을 안내한다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(makeSnapshot([], { snapshotId: null, takenAt: null, previousTakenAt: null, previousViewedAt: null }));
    renderTable();

    expect((await screen.findByText(/아직 순위표가 없습니다/)).textContent).toContain('다음 수집은');
    expect(apiClient.recordRankView).not.toHaveBeenCalled();
  });

  it('펼친 Entry의 순위, 비교 기준, 보이는 줄에서의 위치를 알린다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(compared);
    const onResolveSelection = vi.fn();
    const onSelectEntry = vi.fn();
    renderTable({ selectedEntryId: 3, options: { sort: 'metric' }, onResolveSelection, onSelectEntry });
    await screen.findByText('글 3');

    await waitFor(() => expect(onResolveSelection).toHaveBeenLastCalledWith(expect.objectContaining({ rank: expect.objectContaining({ baselineName: '지난번', position: { index: 3, total: 4 } }) })));

    await userEvent.click(screen.getByRole('link', { name: '글 2' }));
    expect(onSelectEntry).toHaveBeenCalledWith(expect.objectContaining({
      entry: expect.objectContaining({ id: 2, extra: { score: 900, commentCount: 80 } }),
      rank: expect.objectContaining({ position: { index: 2, total: 4 } }),
    }));
  });
});

describe('RankTable 본 기록', () => {
  const setVisibility = (value: DocumentVisibilityState) => vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(value);

  it('순위표가 보이면 본 Snapshot을 기록하고 Feed 목록을 갱신하게 한다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(snapshot);
    const onViewRecorded = vi.fn();
    renderTable({ onViewRecorded });

    await waitFor(() => expect(onViewRecorded).toHaveBeenCalledTimes(1));
    expect(apiClient.recordRankView).toHaveBeenCalledExactlyOnceWith(feed.id, 1);
  });

  it('펼친 Entry에 덮여 있으면 기록하지 않는다', async () => {
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(snapshot);
    const onResolveSelection = vi.fn();
    renderTable({ visible: false, selectedEntryId: 1, onResolveSelection });
    // 순위표를 그린 뒤의 effect까지 끝난 다음에 확인해야, 기록하지 않았다는 말이 뜻을 가진다.
    await waitFor(() => expect(onResolveSelection).toHaveBeenCalled());

    expect(apiClient.recordRankView).not.toHaveBeenCalled();
  });

  it('브라우저 탭이 가려져 있으면 다시 보일 때 기록한다', async () => {
    const hidden = setVisibility('hidden');
    vi.spyOn(apiClient, 'getRankSnapshot').mockResolvedValue(snapshot);
    renderTable();
    // 글이 보인 직후에는 기록하는 effect가 아직 돌지 않았을 수 있다. 탭이 가려졌는지 읽을 때까지 기다린다.
    await waitFor(() => expect(hidden).toHaveBeenCalled());
    expect(apiClient.recordRankView).not.toHaveBeenCalled();

    setVisibility('visible');
    fireEvent(document, new Event('visibilitychange'));

    expect(apiClient.recordRankView).toHaveBeenCalledExactlyOnceWith(feed.id, 1);
  });
});
