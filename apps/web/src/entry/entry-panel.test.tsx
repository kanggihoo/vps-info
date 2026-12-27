// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { EntryView, FeedTitledEntryView } from '@trendboda/api-types';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { ApiError, apiClient } from '@/api-client';
import { EntryChangesProvider } from './entry-changes.tsx';
import { EntryPanel } from './entry-panel.tsx';
import { EntryPreview, PreviewOutlet } from './entry-preview.tsx';
import { makeRankedEntry } from '@/test-fixtures';

const entry: EntryView = {
  id: 7,
  feedId: 'hn-best',
  url: 'https://example.com/7',
  title: '펼친 Entry 제목',
  publishedAt: null,
  author: null,
  summary: '이 Entry의 요약입니다.',
  extra: null,
  firstSeenAt: '2026-11-18T00:00:00.000Z',
  openedAt: null,
  contentStatus: null,
  bookmarkedAt: null,
  translatedTitle: null,
  translatedSummary: null,
};

const titledEntry: FeedTitledEntryView = { ...entry, feedTitle: 'Hacker News Best' };

/** 테스트가 직접 끝내는 요청. 요청이 진행 중인 동안의 화면을 확인할 때 쓴다. */
function makeDeferred<Value>() {
  let resolve!: (value: Value) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<Value>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise;
    reject = rejectPromise;
  });
  return { promise, resolve, reject };
}

/** `selection`을 주면 목록에서 고른 것이고, 주지 않으면 화면 주소로 바로 연 것이다. */
function renderPanel({ withSelection, ...props }: { withSelection: boolean } & Partial<Parameters<typeof EntryPanel>[0]>) {
  return render(
    <TooltipProvider>
      <EntryChangesProvider>
        <EntryPanel
          entryId={entry.id}
          selection={withSelection ? { entry } : undefined}
          feeds={[]}
          onClose={() => {}}
          onStep={() => {}}
          llmChoice={undefined}
          llmChoiceTitle=""
          {...props}
        />
      </EntryChangesProvider>
    </TooltipProvider>,
  );
}

beforeEach(() => {
  vi.spyOn(apiClient, 'markOpened').mockResolvedValue(undefined);
  vi.spyOn(apiClient, 'storedBody').mockResolvedValue({ markdown: null });
  // 버튼에 마우스를 올리면 Radix 툴팁이 열리며 ResizeObserver를 쓴다. jsdom에는 없다.
  vi.stubGlobal('ResizeObserver', class { observe = vi.fn(); unobserve = vi.fn(); disconnect = vi.fn(); });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it('Dev Event가 행사 일정만 주면 대회 기간과 미정인 접수 마감을 구분한다', () => {
  const extra = { eventStartDate: '2027-01-29', eventEndDate: '2027-01-31' };
  renderPanel({ withSelection: true, selection: { entry: { ...entry, feedId: 'devevent-contests', extra } } });
  expect(screen.getByText('2027.01.29 ~ 2027.01.31')).toBeTruthy();
  expect(screen.getByText('마감').nextElementSibling?.textContent).toBe('마감일 미정');
  expect(screen.queryByText('접수 시작')).toBeNull();
});

it('AI Factory의 접수 마감은 대회 종료보다 먼저 올 수 있다', () => {
  const extra = { startDate: '2026-12-11', deadline: '2027-01-07', eventStartDate: '2026-12-11', eventEndDate: '2027-02-22' };
  renderPanel({ withSelection: true, selection: { entry: { ...entry, feedId: 'aifactory-contests', extra } } });
  expect(screen.getByText('2026.12.11 ~ 2027.02.22')).toBeTruthy();
  expect(screen.getByText('2027년 1월 7일')).toBeTruthy();
});

it('DACON 상세에는 접수 시작과 마감 대신 대회 기간을 한 줄로 표시한다', () => {
  const competition = { ...entry, feedId: 'dacon-competitions', extra: { startDate: '2026-05-04', deadline: '2026-06-01' } };
  renderPanel({ withSelection: true, selection: { entry: competition } });
  expect(screen.getByText('대회 기간')).toBeTruthy();
  expect(screen.getByText('2026.05.04 ~ 2026.06.01')).toBeTruthy();
  expect(screen.queryByText('접수 시작')).toBeNull();
});

describe('서재에 저장된 글', () => {
  it('저장본은 원문 재요청 없이 표시하고 외부 이미지와 HTML은 자동 로드하지 않는다', async () => {
    const original = vi.spyOn(apiClient, 'readOriginal');
    vi.mocked(apiClient.storedBody).mockResolvedValue({ markdown: '서재 첫 문단\n\n다음 문단\n\n![그림](https://example.com/pixel)\n\n<img src="https://example.com/remote" />' });
    const { container } = renderPanel({ withSelection: true });
    expect(await screen.findByText('서재 첫 문단')).toBeTruthy();
    expect(screen.getByText('다음 문단')).toBeTruthy();
    expect(screen.getByText('1분')).toBeTruthy();
    expect(container.querySelector('.reading-copy img')).toBeNull();
    expect(original).not.toHaveBeenCalled();
    expect(screen.queryByText(entry.summary!)).toBeNull();
  });

  it('저장본이 늦게 도착해도 사용자가 직접 연 원문을 덮지 않는다', async () => {
    const deferred = makeDeferred<{ markdown: string | null }>();
    vi.mocked(apiClient.storedBody).mockReturnValue(deferred.promise);
    vi.spyOn(apiClient, 'readOriginal').mockResolvedValue({ title: null, markdown: '새 원문', siteName: null, byline: null });
    renderPanel({ withSelection: true });
    await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));
    await screen.findByText('새 원문');
    await act(async () => deferred.resolve({ markdown: '이전 저장본' }));
    expect(screen.getByText('새 원문')).toBeTruthy();
    expect(screen.queryByText('이전 저장본')).toBeNull();
  });
});

describe('EntryPanel 주소로 바로 열기', () => {
  it('받는 동안 불러오는 중 표시를 보이고, 받으면 Entry와 Feed 이름을 보여 준다', async () => {
    const getEntry = vi.spyOn(apiClient, 'getEntry').mockResolvedValue(titledEntry);
    renderPanel({ withSelection: false });

    expect(screen.getByLabelText('불러오는 중')).toBeTruthy();
    expect(await screen.findByRole('heading', { name: '펼친 Entry 제목' })).toBeTruthy();
    expect(screen.getByText('Hacker News Best')).toBeTruthy();
    expect(getEntry).toHaveBeenCalledWith(entry.id);
  });

  it('없는 Entry면 안내 문구를 보여 준다', async () => {
    vi.spyOn(apiClient, 'getEntry').mockRejectedValue(new ApiError('not found', 404, undefined));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel({ withSelection: false });

    expect(await screen.findByText('없는 Entry입니다. 목록에서 다른 Entry를 고르세요.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: '다시 시도' })).toBeNull();
  });

  it('받기에 실패하면 오류를 보이고, 다시 시도하는 동안 오류 대신 불러오는 중 표시를 보인다', async () => {
    const retryRequest = makeDeferred<FeedTitledEntryView>();
    const getEntry = vi
      .spyOn(apiClient, 'getEntry')
      .mockRejectedValueOnce(new Error('network down'))
      .mockReturnValueOnce(retryRequest.promise);
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel({ withSelection: false });

    expect((await screen.findByRole('alert')).textContent).toContain('Entry를 불러오지 못했습니다.');
    expect(consoleError).toHaveBeenCalledWith(expect.objectContaining({ message: 'network down' }));

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getByLabelText('불러오는 중')).toBeTruthy();
    await act(async () => retryRequest.resolve(titledEntry));
    expect(screen.getByRole('heading', { name: '펼친 Entry 제목' })).toBeTruthy();
    expect(getEntry).toHaveBeenCalledTimes(2);
  });

  it('다시 시도도 실패하면 오류를 다시 보여 준다', async () => {
    vi.spyOn(apiClient, 'getEntry').mockRejectedValue(new Error('still down'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel({ withSelection: false });
    await screen.findByRole('alert');

    await userEvent.click(screen.getByRole('button', { name: '다시 시도' }));

    await waitFor(() => expect(apiClient.getEntry).toHaveBeenCalledTimes(2));
    expect((await screen.findByRole('alert')).textContent).toContain('Entry를 불러오지 못했습니다.');
  });
});

describe('EntryPanel 목록에서 골랐을 때', () => {
  it('Entry를 다시 받지 않고 바로 보여 주며 처음 열었다고 서버에 한 번 알린다', async () => {
    const getEntry = vi.spyOn(apiClient, 'getEntry');
    renderPanel({ withSelection: true });

    expect(screen.getByRole('heading', { name: '펼친 Entry 제목' })).toBeTruthy();
    expect(screen.getByText('이 Entry의 요약입니다.')).toBeTruthy();
    await waitFor(() => expect(apiClient.markOpened).toHaveBeenCalledWith(entry.id));
    expect(apiClient.markOpened).toHaveBeenCalledTimes(1);
    expect(getEntry).not.toHaveBeenCalled();
  });
});

describe('EntryPanel Bookmark 버튼', () => {
  it('누르면 저장하는 동안 버튼을 막고 안내하며, 끝나면 눌린 상태로 바꾼다', async () => {
    const saveRequest = makeDeferred<undefined>();
    const setBookmarked = vi.spyOn(apiClient, 'setBookmarked').mockReturnValue(saveRequest.promise);
    renderPanel({ withSelection: true });

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    expect(setBookmarked).toHaveBeenCalledWith(entry.id, true);
    expect((screen.getByRole('button', { name: 'Bookmark' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('Bookmark를 저장하는 중입니다.');
    await act(async () => saveRequest.resolve(undefined));
    const pressedButton = screen.getByRole('button', { name: 'Bookmark 해제' });
    expect(pressedButton.getAttribute('aria-pressed')).toBe('true');
    expect((pressedButton as HTMLButtonElement).disabled).toBe(false);
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('저장에 실패하면 안내를 보이고 상태는 그대로 두며, 다시 눌러 성공하면 안내를 지운다', async () => {
    vi.spyOn(apiClient, 'setBookmarked').mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(undefined);
    renderPanel({ withSelection: true });

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    expect((await screen.findByRole('alert')).textContent).toBe('Bookmark를 변경하지 못했습니다. 다시 시도하세요.');
    expect(screen.getByRole('button', { name: 'Bookmark' }).getAttribute('aria-pressed')).toBe('false');

    await userEvent.click(screen.getByRole('button', { name: 'Bookmark' }));

    await screen.findByRole('button', { name: 'Bookmark 해제' });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('EntryPanel 복사 버튼', () => {
  it('누르면 제목·출처·요약을 담은 Markdown을 클립보드에 쓰고 복사됨을 알린다', async () => {
    userEvent.setup(); // jsdom에 없는 navigator.clipboard를 만든다.
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    renderPanel({ withSelection: true });

    // "복사됨"은 1.5초 뒤 사라진다. findBy*로 polling하면 느린 CI에서 찾기 전에 사라지므로,
    // 클릭부터 act 안에서 해서 클립보드 쓰기 뒤의 상태 변경까지 끝낸 다음 기다리지 않고 바로 찾는다.
    await act(async () => { screen.getByRole('button', { name: '복사' }).click(); });

    screen.getByRole('button', { name: '복사됨' });
    expect(screen.getByRole('status').textContent).toBe('복사됨');
    const [copiedText] = writeText.mock.calls[0];
    expect(copiedText).toContain('title: "펼친 Entry 제목"');
    expect(copiedText).toContain('source: "https://example.com/7"');
    expect(copiedText).toContain('이 Entry의 요약입니다.');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('클립보드에 쓰지 못하면 권한을 확인하라고 안내한다', async () => {
    const user = userEvent.setup();
    vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
    renderPanel({ withSelection: true });

    await user.click(screen.getByRole('button', { name: '복사' }));

    expect((await screen.findByRole('alert')).textContent).toBe('복사하지 못했습니다. 클립보드 권한을 확인하고 다시 시도하세요.');
    expect(screen.getByRole('button', { name: '복사' })).toBeTruthy();
  });
});

describe('읽기 도구 위치', () => {
  it('읽을거리에서 원문을 펼치고 접어도 다섯 도구가 스크롤 영역 밖의 같은 헤더에 남는다', async () => {
    vi.spyOn(apiClient, 'readOriginal').mockResolvedValue({ title: null, markdown: '긴 원문', siteName: null, byline: null });
    const { container } = renderPanel({ withSelection: true, selection: { entry: { ...entry, feedId: 'geeknews' } } });
    const header = container.querySelector('.reader-tools')!;
    const actions = () => [...header.querySelectorAll('[data-tool-code]')].map(node => node.getAttribute('data-tool-code'));
    const keys = ['KeyB', 'KeyO', 'KeyR', 'KeyC', 'KeyT', 'KeyD'];
    expect(actions()).toEqual(keys);
    expect(container.querySelector('.reader-scroll')?.contains(header)).toBe(false);
    expect(screen.getAllByRole('link', { name: '원문 열기' })).toHaveLength(1);
    await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));
    await screen.findByText('긴 원문');
    expect(actions()).toEqual(keys);
    await userEvent.click(screen.getByRole('button', { name: '요약으로 돌아가기' }));
    expect(actions()).toEqual(keys);
    expect(container.querySelector('footer [data-tool-code]')).toBeNull();
  });

  it('모집의 상세에서는 본문 아래의 도구를 유지한다', () => {
    const { container } = renderPanel({ withSelection: true, selection: { entry: { ...entry, feedId: 'jumpit-backend' } } });
    expect(container.querySelector('.reader-tools [data-tool-code="KeyC"]')).toBeNull();
    expect(container.querySelector('footer [data-tool-code="KeyC"]')).toBeTruthy();
  });
});

describe('EntryPanel 원문 읽기 버튼', () => {
  it('누르면 요약 대신 본문을 보이고 복사도 본문으로 하며, 다시 누르면 요약으로 돌아간다', async () => {
    userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
    vi.spyOn(apiClient, 'readOriginal').mockResolvedValue({ title: null, markdown: '원문 본문입니다.', siteName: null, byline: null });
    renderPanel({ withSelection: true });

    await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));

    expect(await screen.findByText('원문 본문입니다.')).toBeTruthy();
    expect(screen.queryByText('이 Entry의 요약입니다.')).toBeNull();
    await act(async () => { screen.getByRole('button', { name: '본문 복사' }).click(); });
    expect(writeText.mock.calls[0][0]).toContain('원문 본문입니다.');

    await userEvent.click(screen.getByRole('button', { name: '요약으로 돌아가기' }));
    expect(screen.getByText('이 Entry의 요약입니다.')).toBeTruthy();
    expect(screen.queryByText('원문 본문입니다.')).toBeNull();
  });

  it('가져오지 못하면 이유와 원문 링크를 보인다', async () => {
    vi.spyOn(apiClient, 'readOriginal').mockRejectedValue(new ApiError('timeout', 502, 'timeout'));
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel({ withSelection: true });

    await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));

    expect((await screen.findByRole('alert')).textContent).toContain('15초 안에 응답하지 않았습니다');
    expect(screen.getByRole('link', { name: '원문 사이트에서 읽기' }).getAttribute('href')).toBe(entry.url);
  });
});

describe('EntryPanel 번역 버튼', () => {
  it('이미 번역이 있으면 다시 요청하지 않고 원제와 번역을 오간다', async () => {
    const translateEntry = vi.spyOn(apiClient, 'translateEntry');
    renderPanel({ withSelection: true, selection: { entry: { ...entry, translatedTitle: '번역된 제목', translatedSummary: '번역된 요약' } } });
    expect(screen.getByRole('heading', { name: '번역된 제목' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: '원문 보기' }));
    expect(screen.getByRole('heading', { name: '펼친 Entry 제목' })).toBeTruthy();
    expect(screen.getByText('이 Entry의 요약입니다.')).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: '번역 보기' }));
    expect(screen.getByRole('heading', { name: '번역된 제목' })).toBeTruthy();
    expect(translateEntry).not.toHaveBeenCalled();
  });

  it('번역에 실패하면 이유별 안내를 보이고, 다시 눌러 성공하면 안내를 지우고 번역을 보여 준다', async () => {
    const translateEntry = vi
      .spyOn(apiClient, 'translateEntry')
      .mockRejectedValueOnce(new ApiError('quota', 456, 'translation-quota'))
      .mockResolvedValueOnce({ translatedTitle: '번역된 제목', translatedSummary: '번역된 요약' });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPanel({ withSelection: true });

    await userEvent.click(screen.getByRole('button', { name: '한국어로 번역' }));

    expect(await screen.findByText('이번 달 DeepL 번역 한도를 다 썼습니다.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '한국어로 번역' })).toBeTruthy();

    await userEvent.click(screen.getByRole('button', { name: '한국어로 번역' }));

    await screen.findByRole('button', { name: '원문 보기' });
    expect(screen.queryByText('이번 달 DeepL 번역 한도를 다 썼습니다.')).toBeNull();
    expect(translateEntry).toHaveBeenCalledTimes(2);
    expect(translateEntry).toHaveBeenCalledWith(entry.id);
  });
});

describe('EntryPanel 이동과 닫기', () => {
  it('이전·다음·닫기 버튼이 목록에 알린다', async () => {
    const onStep = vi.fn();
    const onClose = vi.fn();
    renderPanel({ withSelection: true, onStep, onClose });

    await userEvent.click(screen.getByRole('button', { name: '이전 Entry' }));
    await userEvent.click(screen.getByRole('button', { name: '다음 Entry' }));
    await userEvent.click(screen.getByRole('button', { name: '닫기' }));

    expect(onStep.mock.calls).toEqual([[-1], [1]]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

describe('EntryPanel 순위 수치 표', () => {
  const readRows = () => screen.getAllByRole('row').map((row) => [...row.children].map((cell) => cell.textContent));

  it('지금과 지난번의 순위·점수·댓글을 나눠 보이고 목록에서의 위치를 적는다', () => {
    const rankedEntry = makeRankedEntry(entry.id, 3, { previousRank: 5, metrics: { score: 12_000, commentCount: 40 }, previousMetrics: { score: 11_500, commentCount: 40 } });
    renderPanel({ withSelection: true, selection: { entry, rank: { rankedEntry, baselineName: '지난번', position: { index: 3, total: 100 } } } });

    expect(readRows()).toEqual([
      ['수치', '지금', '지난번', '변화'],
      ['순위', '3', '5', '2계단 오름'],
      ['점수', '12,000', '11,500', '+500'],
      ['댓글', '40', '40', '0'],
    ]);
    expect(screen.getByText('3 / 100')).toBeTruthy();
  });

  it('기준에 없던 Entry는 지금의 값만 보인다', () => {
    const rankedEntry = makeRankedEntry(entry.id, 3, { movement: 'new', previousRank: null, metrics: { score: 120 } });
    renderPanel({ withSelection: true, selection: { entry, rank: { rankedEntry, baselineName: '지난번' } } });

    expect(readRows()).toEqual([['수치', '지금'], ['순위', '3'], ['점수', '120']]);
  });
});

it('자동 수집 실패를 알리고 직접 읽은 뒤 요약으로 돌아와도 실패 표시를 지운다', async () => {
  const read = vi.spyOn(apiClient, 'readOriginal').mockResolvedValue({ title: null, siteName: null, byline: null, markdown: '복구된 본문' });
  renderPanel({ withSelection: true, selection: { entry: { ...entry, contentStatus: 'failed' } } });
  expect(screen.getByText('원문 가져오기 실패')).toBeTruthy();
  expect(read).not.toHaveBeenCalled();
  await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));
  expect(await screen.findByText('복구된 본문')).toBeTruthy();
  expect(read).toHaveBeenCalledTimes(1);
  await userEvent.click(screen.getByRole('button', { name: '요약으로 돌아가기' }));
  expect(screen.queryByText('원문 가져오기 실패')).toBeNull();
});

it('원문 다시 불러오기는 refresh=1로 갱신하고 실패하면 열어 둔 본문을 유지한다', async () => {
  const makeResponse = (markdown: string) => Response.json({ title: null, siteName: 'Example', byline: 'Kim', markdown });
  const fetch = vi.fn().mockResolvedValueOnce(makeResponse('저장한 본문')).mockResolvedValueOnce(makeResponse('갱신한 본문'))
    .mockResolvedValueOnce(Response.json({ reason: 'timeout' }, { status: 502 }));
  vi.stubGlobal('fetch', fetch);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  renderPanel({ withSelection: true });
  const refresh = { name: '원문 다시 불러오기' };
  expect(screen.queryByRole('button', refresh)).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));
  expect(await screen.findByText('저장한 본문')).toBeTruthy();
  await userEvent.click(screen.getByRole('button', refresh));
  expect(await screen.findByText('갱신한 본문')).toBeTruthy();
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(['/api/entries/7/reader', '/api/entries/7/reader?refresh=1']);
  await userEvent.click(screen.getByRole('button', refresh));
  expect((await screen.findByRole('alert')).textContent).toContain('15초');
  expect(screen.getByText('갱신한 본문')).toBeTruthy();
});

it('자동 수집 대기 중에는 실패를 표시하지 않고 바로 읽을 수 있다', async () => {
  vi.spyOn(apiClient, 'readOriginal').mockResolvedValue({ title: null, siteName: null, byline: null, markdown: '직접 요청한 본문' });
  renderPanel({ withSelection: true, selection: { entry: { ...entry, contentStatus: 'deferred' } } });
  expect(screen.queryByText('원문 가져오기 실패')).toBeNull();
  await userEvent.click(screen.getByRole('button', { name: '원문 읽기' }));
  expect(await screen.findByText('직접 요청한 본문')).toBeTruthy();
});

it('Codex Reset 상세에서 X 원문과 글의 첨부를 분리하고 복사할 때도 답글 URL을 제외한다', async () => {
  userEvent.setup();
  const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue(undefined);
  const post = { ...entry, feedId: 'codex-reset', extra: { state: 'signal' },
    url: 'https://x.com/thsottiaux/status/2116405414921384099',
    summary: 'Day 26/ Account switch [Help | 설명](https://t.co/abc) [1K](https://x.com/compose/post?in_reply_to=123)' };
  renderPanel({ withSelection: true, selection: { entry: post } });
  expect(screen.getByRole('heading', { name: '한도 관련 소식 · Day 26' })).toBeTruthy();
  expect(screen.getByText('Day 26/ Account switch')).toBeTruthy();
  const source = screen.getByRole('link', { name: 'X 원문 보기' });
  expect(source.getAttribute('href')).toBe(post.url);
  expect(source.getAttribute('rel')).toBe('noopener noreferrer');
  expect(screen.getByRole('link', { name: /첨부 링크/ }).getAttribute('href')).toBe('https://t.co/abc');
  await act(async () => { screen.getByRole('button', { name: '복사' }).click(); });
  const [text] = write.mock.calls[0];
  expect(text).toContain(post.url);
  expect(text).toContain('https://t.co/abc');
  expect(text).not.toContain('compose/post');
});

it('Codex 미리보기에서도 글을 읽음으로 바꾸지 않고 같은 제목과 원문 링크를 제공한다', async () => {
  const post = { ...entry, feedId: 'codex-reset', extra: { state: 'announced', timingText: '28 Dec 2026, 00:00 UTC' },
    url: 'https://x.com/thsottiaux/status/2136995950824673692', summary: 'Tomorrow ## Log in or sign up for X' };
  const open = vi.fn();
  render(<PreviewOutlet value={document.body}>
    <EntryPreview entry={post} title="Codex Reset" href={() => '#/test'} onOpen={open} />
  </PreviewOutlet>);
  expect(screen.getByRole('heading', { name: '초기화 예고 · 12월 28일 오전 9시까지' })).toBeTruthy();
  expect(screen.getByText('Tomorrow')).toBeTruthy();
  const link = screen.getByRole('link', { name: 'X 원문 보기' });
  expect(link.getAttribute('href')).toBe(post.url);
  expect(link.getAttribute('target')).toBe('_blank');
  expect(open).not.toHaveBeenCalled();
  expect(apiClient.markOpened).not.toHaveBeenCalled();
});
