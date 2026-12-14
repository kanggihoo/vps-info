// @vitest-environment jsdom
/** 실제 App의 달력 → 공고 → 일정 경계와 시간순 읽음 신호를 함께 검증한다. */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { apiClient } from '@/api-client';
import { EntryChangesProvider } from '@/entry/entry-changes';
import { makeEntry, makeFeed } from '@/test-fixtures';
import { JobDetails } from './job-details.tsx';
import { JobsCalendar } from './jobs-calendar.tsx';
import { monthGrid, dueLabel } from './job-dates.ts';
import { savePlan } from './plans.ts';

const job = makeEntry(7, { feedId: 'jumpit-backend', author: '점핏', extra: { deadline: '2026-12-14', location: '서울' } });
const contest = makeEntry(8, { feedId: 'wevity-contests', extra: { deadline: '2026-12-16', prize: '100만 원' } });
const ongoing = makeEntry(9, { feedId: job.feedId, extra: { alwaysOpen: true } });
const past = makeEntry(10, { feedId: job.feedId, extra: { deadline: '2026-12-01' } });
const feeds = [makeFeed({ id: job.feedId, latestEntryId: 10 }), makeFeed({ id: contest.feedId, latestEntryId: 8 })];
const select = vi.fn();

function renderCalendar() {
  return render(<EntryChangesProvider>
    <JobsCalendar selectedEntryId={undefined} feeds={feeds} onSelectEntry={select} makeEntryHref={id => '#/jobs/entries/' + id} />
    <JobDetails entry={job} />
  </EntryChangesProvider>);
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date('2026-12-13T16:00:00Z'));
  vi.spyOn(apiClient, 'listEntriesBefore').mockImplementation(async id => id === job.feedId ? [job, ongoing, past] : [contest]);
  vi.spyOn(apiClient, 'moveReadCursor').mockResolvedValue({ readCursorEntryId: 0 });
});

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  select.mockClear();
});

it('한국 날짜로 마감을 모으고 달과 날짜, 종류별로 거른다. 시간순 커서는 이동하지 않는다', async () => {
  const user = userEvent.setup();
  renderCalendar();
  const click = (name: RegExp) => user.click(screen.getByRole('button', { name }));
  await screen.findByText('모집 달력');
  const list = within(document.querySelector('.jobs-calendar')!);
  await list.findByText('오늘 마감');
  expect(list.getAllByRole('link').map(link => link.getAttribute('href'))).toEqual(['#/jobs/entries/7', '#/jobs/entries/8']);
  expect(list.getByText('D-2')).toBeTruthy();
  await click(/12월 16일 1건/);
  expect(list.queryByText('글 7')).toBeNull();
  await user.click(list.getByText('글 8'));
  expect(select).toHaveBeenCalledWith({ entry: contest });
  await click(/12월 16일 · 1건/);
  await click(/상시·미정/);
  expect(list.getByText('상시')).toBeTruthy();
  await click(/^마감 1/);
  expect(list.getByText('글 10')).toBeTruthy();
  await click(/^공모전/);
  expect(list.getByText('글 8')).toBeTruthy();
  expect(list.queryByText('글 7')).toBeNull();
  await click(/^채용/);
  await click(/다음 달/);
  expect(list.getByText('2027년 1월')).toBeTruthy();
  await click(/이전 달/);
  await click(/^오늘$/);
  await click(/2026년 12월/);
  expect(list.queryByLabelText('12월 14일 1건')).toBeNull();
  expect(apiClient.moveReadCursor).not.toHaveBeenCalled();
});

it('목표일 저장·수정·삭제를 같은 탭에 반영하고 원래 마감일은 그대로 둔다', async () => {
  const user = userEvent.setup();
  renderCalendar();
  await screen.findByText('모집 달력');
  fireEvent.change(screen.getByLabelText('목표일'), { target: { value: '2026-12-20' } });
  fireEvent.change(screen.getByLabelText('일정 이름'), { target: { value: '포트폴리오 제출' } });
  await user.click(screen.getByText('저장'));
  await user.click(screen.getByRole('button', { name: /내 일정/ }));
  expect(screen.getByText('포트폴리오 제출')).toBeTruthy();
  expect(screen.getByLabelText('12월 20일 1건')).toBeTruthy();
  expect(screen.getByText('2026년 12월 14일')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('목표일'), { target: { value: '2026-12-21' } });
  await user.click(screen.getByText('수정'));
  expect(screen.getByLabelText('12월 21일 1건')).toBeTruthy();
  await user.click(screen.getByText('일정 삭제'));
  expect(screen.getByText(/공고 상세에서 목표일/)).toBeTruthy();
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
  await user.click(screen.getByText('저장'));
  expect(screen.getByRole('alert').textContent).toContain('저장하지 못했습니다');
});

it('조회 실패 후 재시도하고 최신 페이지에 없는 이전 공고를 중복 없이 이어 받는다', async () => {
  const page = Array.from({ length: 200 }, (_, i) => makeEntry(11 + i, { feedId: job.feedId, extra: job.extra }));
  const old = makeEntry(4, { feedId: job.feedId, extra: job.extra });
  savePlan(4, { day: '2026-12-18', label: '기존 계획' });
  vi.spyOn(apiClient, 'getEntry').mockResolvedValue({ ...old, feedTitle: '점핏' });
  vi.mocked(apiClient.listEntriesBefore).mockRejectedValueOnce(new Error('offline')).mockImplementation(async (id, before) =>
    id === contest.feedId ? [contest] : before === 11 ? [old] : page);
  render(<EntryChangesProvider><JobsCalendar selectedEntryId={undefined} feeds={[{ ...feeds[0], latestEntryId: 210 }, feeds[1]]} makeEntryHref={String} onSelectEntry={select} /></EntryChangesProvider>);
  fireEvent.click(await screen.findByText('다시 시도'));
  fireEvent.click(await screen.findByText('이전 공고 더 불러오기'));
  await waitFor(() => expect(screen.queryByText(/이전 공고/)).toBeNull());
  expect(apiClient.listEntriesBefore).toHaveBeenCalledWith(job.feedId, 11, 200);
  expect(screen.getByRole('button', { name: /전체 202/ })).toBeTruthy();
  fireEvent.click(screen.getByText('공고 50개 더 보기'));
  expect(screen.getAllByRole('link')).toHaveLength(100);
  fireEvent.click(screen.getByRole('button', { name: /내 일정/ }));
  expect(screen.getByText('기존 계획')).toBeTruthy();
});

it('윤년과 연도 경계, 마감 기한 미확인을 구분한다', () => {
  expect(monthGrid('2024-02').days.at(-1)).toBe('2024-02-29');
  expect(monthGrid('2026-01', -1).month).toBe('2025-12');
  expect(dueLabel(makeEntry(2, { extra: { deadline: '2026-02-30' } }), '2026-02-12')).toBe('마감일 미정');
  expect(dueLabel(makeEntry(3), '2026-12-14')).toBe('마감일 미정');
});
