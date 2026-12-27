/**
 * Feed가 화면에서 어떻게 보이는지 정하는 표(ADR-0011). 카드 종류(글, 저장소, 모델, 논문, 릴리스, 채용·공모전)와
 * 읽기 버튼 비활성 여부가 여기서 정해진다. 화면이 정하는 값이라 Feed 선언이 아니라 web에 둔다.
 * 새 Feed가 글이 아니거나 원문이 본문이 아닌 화면(제품·대시보드·지원 화면)이면 이 표에 한 줄을 더한다.
 * 표의 id가 backend의 Feed 선언과 어긋나지 않는지는 `feed-presentation.test.ts`가 검사한다.
 */

export type CardKind = 'article' | 'repository' | 'model' | 'paper' | 'release' | 'job';

/** 순위표의 대표 수치가 될 수 있는 `metrics` 필드. */
type MetricKey = 'score' | 'starsGained' | 'clicks';

/** 대표 수치의 화면 이름. */
export const METRIC_TITLES: Record<MetricKey, string> = { score: '점수', starsGained: '늘어난 스타', clicks: '조회' };

/** 읽기 버튼을 쓸 수 없을 때 툴팁과 `aria-label`로 알리는 이유. */
export const READER_UNAVAILABLE_MESSAGE = '이 Feed는 원문 읽기를 지원하지 않습니다';

/** 화면이 Feed 하나를 그릴 때 읽는 값. 값을 계산하는 규칙은 `getFeedPresentation`에만 있다. */
export type FeedPresentation = {
  /** Entry 줄과 펼친 화면의 메타 줄 모양. */
  cardKind: CardKind;
  /** 펼친 화면에서 읽기 버튼을 쓸 수 있는지. 버튼 자체는 모든 Feed에서 그려 도구줄의 개수와 위치를 고정한다. */
  readerAvailable: boolean;
  /**
   * 순위표의 대표 수치 이름. 막대와 증감을 이 수치로 그린다. 저장소는 그 기간에 늘어난 스타, 나머지는 점수다.
   * Rank Snapshot의 `metrics`에서 이 이름으로 꺼낸다(ADR-0009).
   */
  changeMetricKey: MetricKey;
  /** Entry 줄과 펼친 화면에 태그 줄을 보일지. */
  showTags: boolean;
};

type PresentationRule = {
  /** 생략하면 글 카드다. */
  cardKind?: CardKind;
  /** true면 읽기 버튼을 비활성으로 둔다. */
  readerUnavailable?: true;
  /** 카드 종류로 정해지는 대표 수치가 정보원에 없을 때 적는다. */
  changeMetricKey?: MetricKey;
};

/**
 * Feed id 또는 Feed Group id → 표시 규칙. Group으로 적으면 그 Group의 Feed 모두에 쓴다.
 * 여기 없는 Feed는 글 카드이고 읽기 버튼을 쓸 수 있다.
 * `job`은 마감이 있는 모집 글(채용 공고·공모전)에 쓴다.
 */
const PRESENTATION_RULES: Record<string, PresentationRule> = {
  trendshift: { cardKind: 'repository' },
  hellogithub: { cardKind: 'repository' },
  'starhistory-weekly': { cardKind: 'repository' },
  // 늘어난 스타를 주지 않고 조회 수만 준다.
  'hellogithub-ranking': { cardKind: 'repository', changeMetricKey: 'clicks' },
  // X의 동적 공지와 가격표·가동률 대시보드는 요약과 원문 링크만 제공한다.
  'codex-reset': { readerUnavailable: true },
  'openrouter-models': { cardKind: 'model', readerUnavailable: true },
  'hf-papers-weekly': { cardKind: 'paper' },
  // 원티드는 서버가 공고 데이터를 직접 읽어 주므로 읽기를 쓸 수 있다(ADR-0013).
  wanted: { cardKind: 'job' },
  // 점핏·사람인은 원문이 지원 화면이 붙은 SPA·이미지 공고라 본문을 추출해도 쓸모가 없다.
  'jumpit-backend': { cardKind: 'job', readerUnavailable: true },
  'saramin-backend': { cardKind: 'job', readerUnavailable: true },
  // 링커리어는 서버가 그린 상세 HTML에 본문이 있어 추출이 된다(2026-11-20 확인). 그래서 읽기를 쓸 수 있다.
  'linkareer-backend': { cardKind: 'job' },
  // 공모전도 주최·마감·분야 태그가 채용 공고와 같은 자리에 들어간다.
  'wevity-contests': { cardKind: 'job' },
  'linkareer-contests': { cardKind: 'job' },
  'devevent-contests': { cardKind: 'job' },
  'aifactory-contests': { cardKind: 'job' },
  'allforyoung-contests': { cardKind: 'job' },
  // DACON은 dacon.io가 브라우저가 아닌 요청에 AWS WAF 챌린지 페이지를 줄 때가 있다(2026-11-20 목록 페이지에서 확인). 본문을 받는다고 기대할 수 없다.
  'dacon-competitions': { cardKind: 'job', readerUnavailable: true },
};

/** 표에 적힌 모든 Feed id·Feed Group id. 표가 backend의 Feed 선언과 어긋나지 않는지 검사하는 테스트가 쓴다. */
export const PRESENTATION_RULE_IDS: readonly string[] = Object.keys(PRESENTATION_RULES);

/**
 * Feed의 표시 값을 정한다. 카드 종류는 Feed id를 먼저 보고 없으면 Feed Group id를 본다.
 * 읽기 버튼은 Feed id나 Feed Group id 중 하나라도 비활성으로 적혀 있으면 쓸 수 없다.
 *
 * @param group - Feed가 든 Feed Group(`FeedSummary.group`). 없거나 아직 모르면 비운다.
 */
export function getFeedPresentation(feedId: string, group?: { id: string } | null): FeedPresentation {
  const feedRule: PresentationRule | undefined = PRESENTATION_RULES[feedId];
  const groupRule: PresentationRule | undefined = group ? PRESENTATION_RULES[group.id] : undefined;
  const cardKind = feedRule?.cardKind ?? groupRule?.cardKind ?? 'article';
  return {
    cardKind,
    readerAvailable: !feedRule?.readerUnavailable && !groupRule?.readerUnavailable,
    changeMetricKey: feedRule?.changeMetricKey ?? groupRule?.changeMetricKey ?? (cardKind === 'repository' ? 'starsGained' : 'score'),
    showTags: cardKind === 'repository' || cardKind === 'job',
  };
}
