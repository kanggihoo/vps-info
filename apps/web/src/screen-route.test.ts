import { describe, expect, it } from 'vitest';
import { makeScreenHash, readScreenFromHash } from './screen-route.ts';

describe('screen-route', () => {
  it('해시를 화면으로 해석한다', () => {
    expect(readScreenFromHash('#/feeds/hn-best')).toEqual({ kind: 'feed', feedId: 'hn-best' });
    expect(readScreenFromHash('#/bookmarks')).toEqual({ kind: 'bookmarks' });
    expect(readScreenFromHash('#/admin')).toEqual({ kind: 'admin' });
    expect(makeScreenHash({ kind: 'admin' })).toBe('#/admin');
    expect(readScreenFromHash('')).toEqual({ kind: 'none' });
    expect(readScreenFromHash('#/unknown')).toEqual({ kind: 'none' });
  });

  it('펼친 Entry를 해석한다', () => {
    expect(readScreenFromHash('#/feeds/hn-best/entries/12')).toEqual({ kind: 'feed', feedId: 'hn-best', entryId: 12 });
    expect(readScreenFromHash('#/bookmarks/entries/3')).toEqual({ kind: 'bookmarks', entryId: 3 });
  });

  it('잘못된 Entry id는 무시하고 Feed 화면으로 본다', () => {
    expect(readScreenFromHash('#/feeds/hn-best/entries/abc')).toEqual({ kind: 'feed', feedId: 'hn-best' });
    expect(readScreenFromHash('#/feeds/hn-best/entries/0')).toEqual({ kind: 'feed', feedId: 'hn-best' });
    expect(readScreenFromHash('#/bookmarks/entries/')).toEqual({ kind: 'bookmarks' });
  });

  it('만든 해시를 다시 읽으면 같은 화면이 된다', () => {
    const feedScreen = { kind: 'feed', feedId: 'youtube/채널 1' } as const;
    expect(readScreenFromHash(makeScreenHash(feedScreen))).toEqual(feedScreen);
    expect(readScreenFromHash(makeScreenHash({ kind: 'bookmarks' }))).toEqual({ kind: 'bookmarks' });
    const entryScreen = { kind: 'feed', feedId: 'youtube/채널 1', entryId: 7 } as const;
    expect(readScreenFromHash(makeScreenHash(entryScreen))).toEqual(entryScreen);
    expect(readScreenFromHash(makeScreenHash({ kind: 'bookmarks', entryId: 9 }))).toEqual({ kind: 'bookmarks', entryId: 9 });
  });

  it('모아 보기와 Bookmark의 Feed View를 해석한다', () => {
    expect(readScreenFromHash('#/rankings')).toEqual({ kind: 'rankings' });
    expect(readScreenFromHash('#/rankings/entries/5')).toEqual({ kind: 'rankings', entryId: 5 });
    expect(readScreenFromHash('#/bookmarks?feedView=jobs')).toEqual({ kind: 'bookmarks', feedView: 'jobs' });
    expect(makeScreenHash({ kind: 'rankings', entryId: 5 })).toBe('#/rankings/entries/5');
    expect(makeScreenHash({ kind: 'bookmarks', feedView: 'jobs' })).toBe('#/bookmarks?feedView=jobs');
  });

  it('순위표를 보는 방식은 Entry를 열고 닫아도 쿼리에 남는다', () => {
    const tableScreen = { kind: 'feed', feedId: 'trendshift-weekly', entryId: 12, view: 'period', show: 'new', sort: 'move' } as const;
    expect(makeScreenHash(tableScreen)).toBe('#/feeds/trendshift-weekly/entries/12?view=period&show=new&sort=move');
    expect(readScreenFromHash(makeScreenHash(tableScreen))).toEqual(tableScreen);
    expect(makeScreenHash({ ...tableScreen, entryId: undefined })).toBe('#/feeds/trendshift-weekly?view=period&show=new&sort=move');
  });

  it('모르는 쿼리 값은 무시한다', () => {
    expect(readScreenFromHash('#/feeds/hn-best?show=best&sort=name&page=2')).toEqual({ kind: 'feed', feedId: 'hn-best' });
    expect(readScreenFromHash('#/bookmarks?feedView=all')).toEqual({ kind: 'bookmarks' });
  });
});
