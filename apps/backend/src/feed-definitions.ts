/**
 * Feed 선언. Feed는 여기서 만든다(ADR-0004).
 *
 * 수집기가 시작할 때 DB에 없는 Feed만 넣는다. `intervalMinutes`와 `rankLimit`은 그때 한 번만 쓰이고,
 * 이후에는 DB의 `feed.interval_minutes`, `feed.rank_limit`을 바꿔서 조정한다(ADR-0009).
 * `id`는 한 번 정하면 바꾸지 않는다. 바꾸면 기존 Entry와 연결이 끊긴 새 Feed가 된다.
 *
 * 한 정보원의 여러 Feed는 Feed Group으로 묶어 화면 왼쪽에 한 줄로 보인다(ADR-0010). 묶음은 화면에만 쓰이고 수집과는 무관하다.
 */
import type { FeedGroupMembership, FeedGroupView, FeedKind } from '@trendboda/api-types';
import { codexResetPolicy } from './notifications/codex-reset.ts';
import type { NotificationPolicy } from './notifications/policy.ts';
import type { HandlerName, HandlerParams } from './collector/handlers/index.ts';

type FeedDefinitionUsing<Name extends HandlerName> = {
  id: string;
  /** 화면에 보이는 이름. */
  title: string;
  handler: Name;
  /** Handler에 넘기는 파라미터. `handler`에 맞지 않으면 컴파일 오류가 난다. */
  params: HandlerParams<Name>;
  /** 처음 만들 때의 수집 주기(분). */
  intervalMinutes: number;
  /** 새 글이 원래 드문 Feed라서 0건을 실패로 보지 않을지 여부(ADR-0005). */
  allowEmpty?: boolean;
  /** 목록 저장 시 적용할 알림 정책. 생략하면 발송하지 않는다(ADR-0026). */
  notification?: NotificationPolicy;
  /**
   * 게시일 하한(`YYYY-MM-DD`, UTC). 이보다 먼저 게시된 항목은 Entry로 저장하지 않는다.
   * 과거 글 전체를 한꺼번에 주는 정보원에만 쓴다. 게시 시각이 없는 항목은 거르지 않는다(GLOSSARY.md First Seen).
   */
  publishedSince?: string;
  /** 공모전 등록일 하한(한국 날짜). 등록일이 없는 정보원은 접수 시작일을 쓴다. */
  contestSince?: string;
  /**
   * 수집을 VPS가 주기대로 시도하지 않고 외부(맥)가 `next_run_at`을 바꿔 깨우는 Feed인지 여부(ADR-0014).
   * true이면 관리자 패널은 주기 편집·일시정지를 제공하지 않고 조회·수동 수집·완전 삭제를 허용한다(ADR-0017).
   * 운영 DB의 `interval_minutes`가 525600으로 따로 설정되어 있어야 한다. 선언의 `intervalMinutes`에는 적지 않는다.
   */
  scheduledExternally?: boolean;
  /** 속한 Feed Group과 축 위의 값. `feedGroupDefinitions`에 있는 Group이어야 한다(ADR-0010). */
  group?: FeedGroupMembership;
} & FeedKindDeclaration;

/** Feed 종류(ADR-0009). 생략하면 Standard Feed다. */
type FeedKindDeclaration =
  | { kind?: 'standard' }
  | {
      kind: 'ranked';
      /** 처음 만들 때 가져올 순위 수. 이후에는 DB 값이 원본이다. */
      rankLimit: number;
    };

/** Feed 하나의 정의. `handler` 값에 따라 `params` 타입이 정해진다. */
export type FeedDefinition = { [Name in HandlerName]: FeedDefinitionUsing<Name> }[HandlerName];

/**
 * 원티드 개발 직군(518)의 직무를 직무군으로 묶은 것. 직무군마다 Standard Feed 하나가 된다.
 * 직무 ID는 원티드 직군·직무 선택 창의 값이고, 이름은 `wanted-handler.ts`의 `JOB_NAMES`에 있다.
 * 한 공고가 두 직무군에 걸리면 Feed마다 Entry가 따로 생긴다(ADR-0002). `wanted-backend`는 예전 Feed id를 이어 쓴다.
 */
const wantedRoleGroups = [
  { role: 'backend', title: '백엔드', feedId: 'wanted-backend', jobIds: [872, 10110, 660, 895, 899, 10231] },
  { role: 'web', title: '웹·프론트', feedId: 'wanted-web', jobIds: [873, 669] },
  { role: 'ai-data', title: 'AI·데이터', feedId: 'wanted-ai-data', jobIds: [1634, 655, 1025, 1024] },
  { role: 'infra', title: '인프라·운영', feedId: 'wanted-infra', jobIds: [674, 665] },
  { role: 'qa-manager', title: 'QA·매니지먼트', feedId: 'wanted-qa-manager', jobIds: [676, 877] },
  { role: 'app', title: '앱', feedId: 'wanted-app', jobIds: [677, 678, 10111] },
] as const;

/** 원티드 직무군마다 Standard Feed 하나를 만든다. */
function makeWantedFeedDefinitions(): FeedDefinition[] {
  return wantedRoleGroups.map(
    ({ role, title, feedId, jobIds }): FeedDefinition => ({
      id: feedId,
      title: `원티드 신입 · ${title}`,
      handler: 'wanted',
      params: { jobIds: [...jobIds] },
      // 공고는 천천히 올라오고, 매번 열린 공고 전체를 받으므로 주기를 늘려도 놓치지 않는다.
      intervalMinutes: 720,
      // VPS의 IP가 막혀 맥의 프록시를 거치므로 맥이 켜졌을 때 맥이 수집을 깨운다(ADR-0014).
      scheduledExternally: true,
      group: { id: 'wanted', variant: { role } },
    }),
  );
}

/**
 * HelloGitHub 순위표의 언어. `tid`는 HelloGitHub의 태그 ID로, 사이트의 태그 목록 응답에 있다.
 * HelloGitHub이 `tid`를 주는 언어는 Python, Java, C++, JavaScript, Rust뿐이다(TypeScript·Go는 없다).
 */
const hellogithubLanguages = [
  { language: 'all', title: '전체 언어', tid: 'all' },
  { language: 'python', title: 'Python', tid: 'Z8PipJsHCX' },
  { language: 'javascript', title: 'JavaScript', tid: 'x3YH09wlKN' },
  { language: 'rust', title: 'Rust', tid: 'D4JBAUo967' },
] as const;

/** HelloGitHub 순위표의 기간과 처음 수집 주기(분). 목록이 천천히 바뀌어 하루 이상 간격을 둔다. */
const hellogithubPeriods = [
  { period: 'monthly', title: '월간', intervalMinutes: 1440 },
  { period: 'yearly', title: '연간', intervalMinutes: 4320 },
] as const;

/** HelloGitHub의 기간 × 언어마다 Ranked Feed 하나를 만든다. 정보원은 한 페이지에 20개를 주고, 2페이지까지 받는다. */
function makeHelloGithubRankingFeedDefinitions(): FeedDefinition[] {
  return hellogithubPeriods.flatMap(({ period, title, intervalMinutes }) =>
    hellogithubLanguages.map(
      ({ language, title: languageTitle, tid }): FeedDefinition => ({
        id: language === 'all' ? `hellogithub-${period}` : `hellogithub-${period}-${language}`,
        title: language === 'all' ? `HelloGitHub ${title}` : `HelloGitHub ${title} · ${languageTitle}`,
        handler: 'hellogithub',
        params: { rankBy: period, tid },
        intervalMinutes,
        kind: 'ranked',
        rankLimit: 40,
        group: { id: 'hellogithub-ranking', variant: { period, language } },
      }),
    ),
  );
}

/**
 * Feed Group 선언. 왼쪽 목록에서는 첫 번째 Feed가 있던 자리에 한 줄로 보인다.
 * 첫 번째 축은 가운데 위쪽 탭으로, 나머지 축은 드롭다운으로 고른다.
 */
export const feedGroupDefinitions: FeedGroupView[] = [
  {
    id: 'hacker-news',
    title: 'Hacker News',
    axes: [
      {
        key: 'section',
        title: '구역',
        values: [
          { value: 'best', title: 'Best' },
          { value: 'show', title: 'Show' },
        ],
      },
    ],
  },
  {
    id: 'producthunt-top',
    title: 'Product Hunt 인기',
    axes: [
      {
        key: 'period',
        title: '기간',
        values: [
          { value: 'weekly', title: '주간' },
          { value: 'monthly', title: '월간' },
          { value: 'yearly', title: '연간' },
        ],
      },
    ],
  },
  {
    id: 'trendshift',
    title: 'Trendshift',
    axes: [
      {
        key: 'period',
        title: '기간',
        values: [
          { value: 'weekly', title: '주간' },
          { value: 'monthly', title: '월간' },
          { value: 'yearly', title: '연간' },
        ],
      },
      {
        key: 'language',
        title: '언어',
        values: [
          { value: 'all', title: '전체 언어' },
          { value: 'typescript', title: 'TypeScript' },
          { value: 'python', title: 'Python' },
        ],
      },
    ],
  },
  {
    id: 'hellogithub-ranking',
    title: 'HelloGitHub 순위',
    axes: [
      {
        key: 'period',
        title: '기간',
        values: [
          { value: 'monthly', title: '월간' },
          { value: 'yearly', title: '연간' },
        ],
      },
      {
        key: 'language',
        title: '언어',
        values: hellogithubLanguages.map(({ language, title }) => ({ value: language, title })),
      },
    ],
  },
  {
    id: 'wanted',
    title: '원티드 신입',
    axes: [
      {
        key: 'role',
        title: '직무군',
        values: wantedRoleGroups.map(({ role, title }) => ({ value: role, title })),
      },
    ],
  },
];

/**
 * Trendshift 순위표의 기간과 처음 수집 주기(분). 기간이 길수록 순위가 천천히 바뀌어 덜 자주 가져온다.
 * 일간은 수집하지 않는다(docs/feeds.md).
 */
const trendshiftPeriods = [
  { period: 'weekly', title: '주간', intervalMinutes: 360 },
  { period: 'monthly', title: '월간', intervalMinutes: 720 },
  { period: 'yearly', title: '연간', intervalMinutes: 1440 },
] as const;

/** 수집하는 Trendshift 언어. `undefined`는 전체 언어다. 하나를 더하면 기간 수만큼 Feed가 는다. */
const trendshiftLanguages = [undefined, 'TypeScript', 'Python'] as const;

/** Trendshift의 기간 × 언어마다 Ranked Feed 하나를 만든다. 정보원이 한 번에 25개를 준다. */
function makeTrendshiftFeedDefinitions(): FeedDefinition[] {
  return trendshiftPeriods.flatMap(({ period, title, intervalMinutes }) =>
    trendshiftLanguages.map(
      (language): FeedDefinition => ({
        id: language ? `trendshift-${period}-${language.toLowerCase()}` : `trendshift-${period}`,
        title: language ? `Trendshift ${title} · ${language}` : `Trendshift ${title}`,
        handler: 'trendshift',
        params: { period, language },
        intervalMinutes,
        kind: 'ranked',
        rankLimit: 25,
        group: { id: 'trendshift', variant: { period, language: language?.toLowerCase() ?? 'all' } },
      }),
    ),
  );
}

/** Product Hunt 리더보드의 기간과 처음 수집 주기(분). 일간은 수집하지 않는다. */
const productHuntPeriods = [
  { period: 'weekly', title: '주간', intervalMinutes: 360 },
  { period: 'monthly', title: '월간', intervalMinutes: 720 },
  { period: 'yearly', title: '연간', intervalMinutes: 1440 },
] as const;

/** Product Hunt의 기간마다 Ranked Feed 하나를 만든다. 이번 주·달·해에 Featured에 오른 제품의 추천수 순위다. */
function makeProductHuntFeedDefinitions(): FeedDefinition[] {
  return productHuntPeriods.map(
    ({ period, title, intervalMinutes }): FeedDefinition => ({
      id: `producthunt-${period}`,
      title: `Product Hunt ${title}`,
      handler: 'producthunt',
      params: { period },
      intervalMinutes,
      kind: 'ranked',
      rankLimit: 30,
      group: { id: 'producthunt-top', variant: { period } },
    }),
  );
}

export const feedDefinitions: FeedDefinition[] = [
  {
    id: 'hn-best',
    title: 'Hacker News Best',
    handler: 'hackernews',
    params: { section: 'best' },
    intervalMinutes: 360,
    kind: 'ranked',
    rankLimit: 100,
    group: { id: 'hacker-news', variant: { section: 'best' } },
  },
  {
    id: 'hn-show',
    title: 'Show HN',
    handler: 'hackernews',
    params: { section: 'show' },
    intervalMinutes: 360,
    kind: 'ranked',
    rankLimit: 60,
    group: { id: 'hacker-news', variant: { section: 'show' } },
  },
  { id: 'geeknews', title: 'GeekNews', handler: 'rss', params: { url: 'https://news.hada.io/rss/news' }, intervalMinutes: 60 },
  ...makeProductHuntFeedDefinitions(),
  {
    id: 'openai-news',
    title: 'OpenAI News',
    handler: 'rss',
    params: { url: 'https://openai.com/news/rss.xml' },
    intervalMinutes: 360,
    // RSS에 2015년부터의 글 전체가 들어 있다.
    publishedSince: '2026-01-01',
  },
  {
    id: 'codex-reset',
    title: 'Codex Reset',
    handler: 'codex-reset',
    params: {},
    intervalMinutes: 5,
    notification: codexResetPolicy,
  },
  {
    id: 'openai-developer-blog',
    title: 'OpenAI 개발자 블로그',
    handler: 'openai-developer-blog',
    params: {},
    intervalMinutes: 360,
    publishedSince: '2026-12-01',
  },
  {
    id: 'openrouter-models',
    title: 'OpenRouter 새 모델',
    handler: 'openrouter-models',
    params: {},
    intervalMinutes: 360,
    // API가 매번 등록된 모델 전체를 준다. 게시 시각은 모델이 OpenRouter에 추가된 날이다.
    publishedSince: '2026-01-01',
  },
  { id: 'hf-papers-weekly', title: 'Hugging Face 주간 인기 논문', handler: 'huggingface-papers', params: { period: 'week' }, intervalMinutes: 720 },
  { id: 'hellogithub', title: 'HelloGitHub', handler: 'hellogithub', params: {}, intervalMinutes: 1440 },
  {
    id: 'devto-top-week',
    title: 'dev.to 주간 인기글',
    handler: 'devto',
    params: { topDays: 7 },
    intervalMinutes: 360,
    kind: 'ranked',
    rankLimit: 60,
  },
  {
    id: 'starhistory-weekly',
    title: 'Star History 주간 급상승',
    handler: 'starhistory',
    params: {},
    // 다른 Ranked Feed(6시간~3일)보다 훨씬 길게 7일로 둔다. 정보원이 주 1회(월~일 기간)만 순위표를 바꾸는데,
    // 처음 보는 순위표는 "직전 수집"과 비교한다(ADR-0022). 더 자주 받으면 같은 주의 순위표끼리 비교되어
    // 변동이 모두 사라진다. 한 주에 한 번 받으면 직전 수집이 곧 지난주다.
    // 갱신 요일이 확실하지 않아 한 주를 건너뛰거나 같은 주를 두 번 받을 수 있다. 어긋나면 관리 화면에서 주기를 바꾼다.
    intervalMinutes: 10080,
    kind: 'ranked',
    rankLimit: 20,
  },
  ...makeTrendshiftFeedDefinitions(),
  ...makeHelloGithubRankingFeedDefinitions(),
  { id: 'claude-changelog', title: 'Claude 변경 로그', handler: 'claude-changelog', params: {}, intervalMinutes: 360 },
  { id: 'claude-dev-blog', title: 'claude.dev 블로그', handler: 'rss', params: { url: 'https://claude.dev/rss.xml' }, intervalMinutes: 720 },
  {
    id: 'claude-articles',
    title: 'Claude Articles',
    handler: 'rss',
    params: { url: 'https://claude.com/resources/articles/rss.xml' },
    intervalMinutes: 720,
    publishedSince: '2026-12-01',
  },
  { id: 'higgsfield-blogs', title: 'Higgsfield 블로그', handler: 'higgsfield-blogs', params: {}, intervalMinutes: 360 },
  {
    id: 'google-deepmind-blog',
    title: 'Google DeepMind 블로그',
    handler: 'rss',
    params: { url: 'https://deepmind.google/blog/rss.xml' },
    intervalMinutes: 360,
    // RSS가 최신 100건(약 9개월 치)을 고정으로 준다.
    publishedSince: '2026-11-01',
  },
  {
    id: 'google-ai-blog',
    title: 'Google AI 블로그',
    handler: 'rss',
    params: { url: 'https://blog.google/innovation-and-ai/technology/ai/rss/' },
    intervalMinutes: 360,
  },
  {
    id: 'google-products-blog',
    title: 'Google 제품·플랫폼 블로그',
    handler: 'rss',
    params: { url: 'https://blog.google/products-and-platforms/rss/' },
    intervalMinutes: 360,
  },
  {
    id: 'google-research-blog',
    title: 'Google Research 블로그',
    handler: 'rss',
    params: { url: 'https://research.google/blog/rss/' },
    intervalMinutes: 720,
    // RSS가 최신 100건(약 1년 치)을 고정으로 준다.
    publishedSince: '2026-11-01',
  },
  {
    id: 'google-developers-blog',
    title: 'Google Developers 블로그',
    handler: 'rss',
    params: { url: 'https://developers.googleblog.com/rss/' },
    intervalMinutes: 360,
  },
  {
    id: 'google-cloud-dev-blog',
    title: 'Google Cloud 개발자 블로그',
    handler: 'rss',
    params: { url: 'https://cloudblog.withgoogle.com/topics/developers-practitioners/rss/' },
    intervalMinutes: 360,
  },
  // 국내·글로벌 기업 기술 블로그. 첫 수집에서 과거 글이 한꺼번에 쌓이지 않도록 2026-11-01 하한을 둔다.
  { id: 'toss-tech', title: '토스 테크', handler: 'rss', params: { url: 'https://toss.tech/rss.xml' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'woowahan-tech', title: '우아한형제들 기술블로그', handler: 'rss', params: { url: 'https://techblog.woowahan.com/feed/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'naver-d2', title: '네이버 D2', handler: 'rss', params: { url: 'https://d2.naver.com/d2.atom' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'kakao-tech', title: '카카오 기술블로그', handler: 'rss', params: { url: 'https://tech.kakao.com/feed/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'daangn-tech', title: '당근 기술블로그', handler: 'rss', params: { url: 'https://medium.com/feed/daangn' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'line-engineering', title: '라인 기술블로그', handler: 'rss', params: { url: 'https://engineering.linecorp.com/ko/feed/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'kakaopay-tech', title: '카카오페이 기술블로그', handler: 'rss', params: { url: 'https://tech.kakaopay.com/rss.xml' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'aws-korea-tech', title: 'AWS 코리아 기술블로그', handler: 'rss', params: { url: 'https://aws.amazon.com/ko/blogs/tech/feed/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'samsung-tech', title: '삼성전자 기술블로그', handler: 'rss', params: { url: 'https://techblog.samsung.com/rss' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'musinsa-tech', title: '무신사 기술블로그', handler: 'rss', params: { url: 'https://medium.com/feed/musinsa-tech' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'cloudflare-blog', title: 'Cloudflare 블로그', handler: 'rss', params: { url: 'https://blog.cloudflare.com/rss/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'meta-engineering', title: 'Meta Engineering', handler: 'rss', params: { url: 'https://engineering.fb.com/feed/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  // Vercel 공식 Atom 피드는 Changelog가 대다수라 `/blog/` 경로만 거른다.
  { id: 'vercel-blog', title: 'Vercel 블로그', handler: 'rss', params: { url: 'https://vercel.com/atom', urlPrefix: 'https://vercel.com/blog/' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  { id: 'stripe-blog', title: 'Stripe 블로그', handler: 'rss', params: { url: 'https://stripe.com/blog/feed.rss' }, intervalMinutes: 720, publishedSince: '2026-11-01' },
  ...makeWantedFeedDefinitions(),
  { id: 'jobkorea-dev', title: '잡코리아 신입 · AI·개발·데이터', handler: 'jobkorea', params: {}, intervalMinutes: 360 },
  { id: 'jumpit-backend', title: '점핏 백엔드 신입', handler: 'jumpit', params: {}, intervalMinutes: 360 },
  { id: 'saramin-backend', title: '사람인 백엔드 신입', handler: 'saramin', params: {}, intervalMinutes: 360 },
  { id: 'linkareer-backend', title: '링커리어 백엔드 신입', handler: 'linkareer', params: {}, intervalMinutes: 360 },
  // 공모전은 하루 수십 개씩 천천히 올라오고 목록이 며칠 치를 덮으므로 하루 1회 수집한다.
  // 두 사이트에 함께 올라온 공모전은 Feed마다 Entry가 따로 생긴다(ADR-0002). 분야로 Feed를 나누지 않는다.
  { id: 'wevity-contests', title: '위비티 공모전', handler: 'wevity', params: {}, intervalMinutes: 1440 },
  { id: 'linkareer-contests', title: '링커리어 공모전', handler: 'linkareer-contest', params: {}, intervalMinutes: 1440 },
  // DACON은 AI·데이터 경진대회만 올라오고 한 달에 몇 개 수준이라 하루 1회면 충분하다.
  { id: 'dacon-competitions', title: 'DACON 경진대회', handler: 'dacon', params: {}, intervalMinutes: 1440 },
  { id: 'devevent-contests', title: 'Dev Event 해커톤·공모전', handler: 'devevent', params: {}, intervalMinutes: 1440, contestSince: '2026-12-01' },
  { id: 'aifactory-contests', title: 'AI Factory 경진대회', handler: 'aifactory', params: {}, intervalMinutes: 1440, contestSince: '2026-12-01' },
  { id: 'allforyoung-contests', title: '요즘것들 IT/AI/데이터 공모전', handler: 'allforyoung', params: {}, intervalMinutes: 1440, contestSince: '2026-12-01', allowEmpty: true },
  { id: 'yc-companies', title: 'Y Combinator 스타트업', handler: 'yc-companies', params: { minYear: 2026 }, intervalMinutes: 1440 },
];

const feedDefinitionsById = new Map(feedDefinitions.map((definition) => [definition.id, definition]));

/**
 * id로 Feed 선언을 찾는다. 선언에 없는 id(DB에만 남은 예전 Feed 등)면 `undefined`다.
 * 선언 조회는 이 함수로만 한다. 없는 Feed를 어떻게 다룰지(404, 건너뜀, id 그대로 표시)는 호출부가 정한다.
 * @param feedId Feed 선언의 `id`.
 */
export function findFeedDefinition(feedId: string): FeedDefinition | undefined {
  return feedDefinitionsById.get(feedId);
}

/**
 * Feed의 종류(ADR-0009). 선언에서 `kind`를 생략하면 Standard Feed다.
 * @param definition Feed 선언.
 */
export function feedKind(definition: FeedDefinition): FeedKind {
  return definition.kind ?? 'standard';
}

/** 최초 등록할 때만 본문 미리 수집을 켜는 Feed. 이후 설정은 DB가 소유한다(ADR-0023). */
export const initialContentPrefetchFeeds: ReadonlySet<string> = new Set([
  'geeknews', 'openai-news', 'openai-developer-blog', 'claude-changelog', 'claude-dev-blog', 'claude-articles', 'higgsfield-blogs',
  'toss-tech', 'line-engineering', 'kakaopay-tech', 'aws-korea-tech',
  'cloudflare-blog', 'meta-engineering', 'vercel-blog', 'stripe-blog',
  'yc-companies',
]);

/** 로컬 CLI(`vps-info`)에서 원문 본문을 추출·업로드할 수 있는 Feed. 원티드(한국 IP 필요)·점핏·사람인을 포함한다. */
export function supportsLocalContentSync(definition: FeedDefinition): boolean {
  return !['codex-reset', 'openrouter-models', 'dacon-competitions'].includes(definition.id);
}

/** 외부에서 깨우는 원티드와 원문 읽기를 지원하지 않는 Feed는 제외한다(ADR-0011, ADR-0023). */
export function supportsContentPrefetch(definition: FeedDefinition): boolean {
  return !definition.scheduledExternally &&
    !['codex-reset', 'openrouter-models', 'dacon-competitions'].includes(definition.id);
}
