import { describe, expect, it } from 'vitest';
import { getFeedPresentation, PRESENTATION_RULE_IDS } from './feed-presentation.ts';
import { feedDefinitions, feedGroupDefinitions, supportsContentPrefetch } from '@trendboda/backend/feed-definitions';

describe('getFeedPresentation cardKind', () => {
  it.each(['devevent-contests', 'aifactory-contests', 'allforyoung-contests'])('%s는 원문을 읽을 수 있는 모집 공고다', id => {
    expect(getFeedPresentation(id)).toMatchObject({ cardKind: 'job', readerAvailable: true, showTags: true });
  });

  it('Feed id, Feed Group id 순서로 찾고 없으면 글 카드다', () => {
    expect(getFeedPresentation('openrouter-models').cardKind).toBe('model');
    expect(getFeedPresentation('trendshift-weekly-python', { id: 'trendshift' }).cardKind).toBe('repository');
    expect(getFeedPresentation('hn-best', { id: 'hacker-news' }).cardKind).toBe('article');
    expect(getFeedPresentation('geeknews').cardKind).toBe('article');
    expect(getFeedPresentation('wanted-backend', { id: 'wanted' }).cardKind).toBe('job');
    expect(getFeedPresentation('jumpit-backend').cardKind).toBe('job');
  });
});

describe('getFeedPresentation changeMetricKey', () => {
  it('저장소는 늘어난 스타, 나머지는 점수의 증감을 본다', () => {
    expect(getFeedPresentation('trendshift-weekly', { id: 'trendshift' }).changeMetricKey).toBe('starsGained');
    expect(getFeedPresentation('hn-best', { id: 'hacker-news' }).changeMetricKey).toBe('score');
    // HelloGitHub 순위는 늘어난 스타를 주지 않아 조회 수를 본다.
    expect(getFeedPresentation('hellogithub-monthly', { id: 'hellogithub-ranking' }).changeMetricKey).toBe('clicks');
  });
});

describe('getFeedPresentation showTags', () => {
  it('저장소와 모집 글(채용 공고·공모전)만 태그 줄을 보인다', () => {
    expect(getFeedPresentation('trendshift-weekly', { id: 'trendshift' }).showTags).toBe(true);
    expect(getFeedPresentation('wanted-backend', { id: 'wanted' }).showTags).toBe(true);
    expect(getFeedPresentation('linkareer-contests').showTags).toBe(true);
    expect(getFeedPresentation('geeknews').showTags).toBe(false);
    expect(getFeedPresentation('openrouter-models').showTags).toBe(false);
  });
});

describe('getFeedPresentation readerAvailable', () => {
  it('제품·대시보드·지원 화면으로 가는 Feed는 읽기 버튼을 비활성으로 둔다', () => {
    for (const feedId of ['openrouter-models', 'dacon-competitions']) {
      expect(getFeedPresentation(feedId).readerAvailable).toBe(false);
    }
  });

  it('Feed Group id가 비활성으로 적혀 있으면 그 Group의 Feed도 쓸 수 없다', () => {
    expect(getFeedPresentation('openrouter-models-free', { id: 'openrouter-models' }).readerAvailable).toBe(false);
  });

  it('나머지 Feed와 Feed Group의 Feed는 쓸 수 있다. Product Hunt·원티드·링커리어도 쓸 수 있다', () => {
    expect(getFeedPresentation('techcrunch').readerAvailable).toBe(true);
    expect(getFeedPresentation('trendshift-weekly', { id: 'trendshift' }).readerAvailable).toBe(true);
    expect(getFeedPresentation('producthunt').readerAvailable).toBe(true);
    expect(getFeedPresentation('wanted-backend', { id: 'wanted' }).readerAvailable).toBe(true);
    expect(getFeedPresentation('jumpit-backend').readerAvailable).toBe(true);
    expect(getFeedPresentation('saramin-backend').readerAvailable).toBe(true);
    expect(getFeedPresentation('linkareer-backend').readerAvailable).toBe(true);
    expect(getFeedPresentation('linkareer-contests').readerAvailable).toBe(true);
  });});

describe('표와 backend Feed 선언', () => {
  it('외부 스케줄과 원문 읽기 미지원 Feed만 본문 미리 수집을 할 수 없다', () => {
    for (const definition of feedDefinitions) {
      const { readerAvailable } = getFeedPresentation(definition.id, definition.group);
      expect(supportsContentPrefetch(definition), definition.id).toBe(!definition.scheduledExternally && readerAvailable);
    }
  });

  it('표의 모든 id가 backend의 Feed 또는 Feed Group으로 선언돼 있다', () => {
    const declaredIds = new Set([...feedDefinitions, ...feedGroupDefinitions].map((definition) => definition.id));
    expect(declaredIds.size).toBeGreaterThan(0);
    expect(PRESENTATION_RULE_IDS.filter((id) => !declaredIds.has(id))).toEqual([]);
  });
});
