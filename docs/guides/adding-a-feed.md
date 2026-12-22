# 새 Feed 추가하기

이 문서만 보고 새 Feed를 연동할 수 있게 쓴 지침서다. 용어는 [GLOSSARY.md](../../GLOSSARY.md)를 따른다.

## 1. 먼저 알아야 할 구조

```
정보원(RSS, API, HTML) ──▶ collector ──▶ PostgreSQL ◀── app(API + 화면) ◀── 브라우저
                           (수집 실행)                  (조회·읽음 상태·운영 설정)
```

- **collector**(`apps/backend/src/collector/`)와 **app**(`apps/backend/src/server/`, `apps/web/`)은 별도 컨테이너다. 둘은 DB로만 연결된다.
  Feed를 추가하는 일은 거의 전부 collector 쪽이다. 화면은 글이 아닌 Feed의 카드 종류를 적을 때만 고친다(2장).
- collector는 상주하면서 30초마다 자동 수집 기한이 된 Feed와 수동 요청이 있는 Feed를 찾아 **하나씩** 수집한다.
  일시정지한 Feed는 자동 수집·재시도에서 제외하지만 수동 요청은 허용한다(ADR-0017).
- Feed 하나를 한 번 수집하는 것을 **Fetch Attempt**라 하고, 성공이든 실패든 `fetch_attempt`에 한 행이 남는다.
- Feed는 **Standard Feed**(새 글이 쌓이는 목록, 기본)와 **Ranked Feed**(정보원이 매기는 순위표) 둘 중 하나다(ADR-0009).
  Ranked Feed는 수집할 때마다 순위표를 `rank_snapshot`에 남기고, 화면은 사용자가 지난번에 본 순위표와 비교한 변동으로 보여 준다(ADR-0022).

그림으로 보려면 [docs/diagrams/](../diagrams/)의 세 다이어그램을 연다.

### Fetch Attempt 한 번의 흐름

`apps/backend/src/shared/fetch-attempt.ts`의 `runFetchAttempt`가 트랜잭션·실패 기록·INSERT를 맡고,
Handler가 돌려준 목록을 무엇으로 저장할지의 규칙(2~5번의 자르기·0건 판정·게시일 거르기·정렬·Dedup Key·Rank Snapshot 중복 제거)은
순수 함수 `planFetchResult`(`shared/fetch-result-plan.ts`)가 한 번에 계산한다. 규칙의 순서가 곧 의미라서 한곳에 묶었다.

1. `fetch_attempt`에 `running` 행을 넣는다.
2. Feed 선언의 `handler`로 등록된 **Handler**를 부른다. Handler는 **EntryDraft 목록만** 돌려준다.
   Ranked Feed면 `feed.rank_limit`을 context의 `rankLimit`으로 넘기고, 돌려받은 목록을 앞에서부터 그 개수로 자른다.
3. 0건이면 실패다(`allowEmpty: true`인 Feed는 예외).
   Feed 선언에 `publishedSince`가 있으면 이 검사 **뒤에** 그보다 먼저 게시된 항목을 버린다. 그래서 걸러진 뒤 0건은 성공이다.
4. EntryDraft를 게시 시각순으로 `entry`에 넣는다. 이미 있는 항목(같은 Dedup Key)은 조용히 건너뛴다.
   처음 넣는 Entry의 `extra`에는 `metrics`를 합쳐 처음 봤을 때의 값으로 남긴다.
5. Ranked Feed면 Handler가 돌려준 순서대로 Rank를 매겨 `rank_snapshot`에 넣는다(Rank마다 한 행, `metrics` 포함). 순위가 직전과 같아도 넣는다.
6. 결과를 기록한다.
   - 성공: `fetch_attempt.status = success`, `feed.consecutive_failures = 0`, `next_run_at = 지금 + 주기`
   - 실패: `status = failed`와 오류 메시지, `consecutive_failures + 1`, `next_run_at = 지금 + min(5분 × 3^(연속 실패−1), 주기)`

### 역할 경계 (ADR-0006)

| 누가 | 하는 일 |
|---|---|
| **Handler** | 정보원을 호출해 응답을 EntryDraft 목록으로 바꾼다. **이것만** 한다 |
| **공통 HTTP 클라이언트**(`http-client.ts`) | 타임아웃 10초, 재시도 2회(네트워크 오류·408·425·429·5xx만) |
| **코어**(`fetch-attempt.ts`, `fetch-result-plan.ts`) | 0건 판정, 게시일 거르기, Dedup Key 계산(`planFetchResult`), 저장, Rank Snapshot 저장, Fetch Attempt 기록, 다음 실행 시각 |
| **DB 제약** | `UNIQUE(feed_id, dedup_key)`로 중복 방어 |

Handler 안에서 재시도·타임아웃·저장·중복 확인을 직접 구현하지 않는다.

## 2. 공통 형태: EntryDraft

모든 Handler는 정보원이 무엇이든 이 형태로 돌려준다(`apps/backend/src/shared/entry-draft.ts`).

| 필드 | 필수 | 넣는 값 |
|---|---|---|
| `url` | ✅ | 원문 링크. 화면에서 제목을 누르면 여기로 간다 |
| `title` | ✅ | 제목 |
| `externalId` | | 정보원이 주는 고유 ID(글 번호, 영상 ID, guid). **있으면 반드시 넣는다.** 없으면 정규화한 URL로 중복을 판정한다 |
| `publishedAt` | | 정보원이 준 게시 시각(`Date`). 표시용이다. 정렬은 처음 수집한 순서(First Seen)로 한다 |
| `author` | | 작성자 이름 하나(문자열) |
| `summary` | | 짧은 **평문** 요약. `toSummaryText(html)`(`summary-text.ts`)로 만든다. 태그를 걷고 공백을 합쳐 500자로 자른다 |
| `extra` | | Feed 고유 필드 중 **화면에 보여 줄 것** 가운데 변하지 않는 값(예: HN의 `commentsUrl`, 저장소 언어) |
| `metrics` | | 수집할 때마다 바뀌는 수치(예: HN의 `score`, `commentCount`). Ranked Feed는 매번 Rank Snapshot에 남긴다 |
| `raw` | ✅ | 정보원이 준 원본 그대로. 내부 보존용이며 API로 나가지 않는다(ADR-0003) |

화면은 **카드 종류**에 따라 `extra`·`metrics`에서 정해진 이름의 필드를 꺼내 보여 준다(`apps/web/src/entry/entry-meta.tsx`).
Feed의 카드 종류는 화면 쪽 표 `apps/web/src/feed/feed-presentation.ts`에 Feed id(또는 Feed Group id)로 적는다. 적지 않으면 글 카드다.

카드 종류는 Feed가 어느 **Feed View**에 놓일지도 정한다(ADR-0021). 따로 적는 곳은 없다.

| 선언 | Feed View |
|---|---|
| `kind: 'ranked'` | 순위 |
| Standard이고 카드 종류가 `job` | 모집 |
| 그 밖의 Standard | 읽을거리 |

채용 공고나 공모전 Feed에 `job`을 빠뜨리면 읽을거리에 나타난다. 한 Feed Group의 Feed는 같은 Feed View에 놓여야 하므로 카드 종류는 Group id로 적는다.

| 카드 종류 | 이런 Feed | 화면이 읽는 필드 |
|---|---|---|
| `article` (기본) | 뉴스·글 | `score`(인기도: 추천수, 좋아요), `commentCount`, `commentsUrl` |
| `repository` | GitHub 저장소 | `language`, `stars`, `starsGained`(기간 내 스타), `forks`, `tags`(문자열 배열), `clicks`(HelloGitHub 조회 수), `commentCount`, `trendshiftUrl`·`hellogithubUrl` |
| `model` | LLM 모델 | `contextLength`, `promptPricePerToken`·`completionPricePerToken`(토큰 1개당 달러, 문자열) |
| `paper` | 논문 | `score`(추천수), `commentCount`, `arxivUrl` |
| `release` | 버전 릴리스 | 따로 읽는 필드 없음. 요약을 4줄까지 보인다 |
| `job` | 채용 공고·공모전(마감이 있는 모집 글) | `author`(회사), `location`, `career`, `deadline`(`YYYY-MM-DD`), `alwaysOpen`, `tags`(기술스택·직무). 채용 Handler는 `job-posting.ts`의 변환을 함께 쓴다 |

Standard Feed는 `extra`와 `metrics`가 합쳐진 처음 값을, Ranked Feed 순위표는 최신 Snapshot의 `metrics`를 보여 준다.
순위표의 대표 수치와 그 변화는 저장소 카드면 `starsGained`, 나머지는 `score`로 계산한다.
그 수치를 주지 않는 정보원은 `feed-presentation.ts`의 규칙에 `changeMetricKey`를 적는다. HelloGitHub 순위는 `starsGained`가 없어 `clicks`를 쓴다.
두 곳 중 어디에 넣을지 헷갈리면 "다음 수집 때 값이 바뀌는가"로 정한다. 표에 없는 필드를 화면에 보이려면 `entry-meta.tsx`를 고친다.

## 3. 어떤 경우인가

```
정보원이 RSS나 Atom을 주는가?
├─ 예 → [A] 선언 한 줄만 추가 (YouTube 채널도 여기)
└─ 아니오 → 기존 Handler 중 파라미터만 바꿔 쓸 수 있는 게 있는가? (예: hackernews의 section)
            ├─ 예 → [A] 선언 한 줄만 추가
            └─ 아니오 → [B] 새 Handler 작성 + 선언 추가
```

지금 있는 Handler:

| 이름 | 파일 | 파라미터 | 쓰는 곳 |
|---|---|---|---|
| `rss` | `rss-handler.ts` | `{ url, urlPrefix? }` | RSS·Atom 전부. YouTube 채널은 `https://www.youtube.com/feeds/videos.xml?channel_id=<채널ID>`. `urlPrefix`로 링크 경로를 거를 수 있다 |
| `hackernews` | `hackernews-handler.ts` | `{ section: 'best' \| 'show' }` | Hacker News 공식 API. 상위 `rankLimit`개 |
| `openrouter-models` | `openrouter-models-handler.ts` | `{}` | OpenRouter 모델 목록 API |
| `huggingface-papers` | `huggingface-papers-handler.ts` | `{ period: 'week' \| 'month' }` | HF Papers API. 지난주·지난달 추천수 상위 30편 |
| `hellogithub` | `hellogithub-handler.ts` | `{ rankBy?: 'monthly' \| 'yearly', tid? }` | HelloGitHub 추천 저장소 API. 비우면 최신 월간호 첫 페이지, 있으면 기간·태그별 `rankLimit`개 |
| `devto` | `devto-handler.ts` | `{ topDays }` | dev.to API. 최근 N일 반응 상위 `rankLimit`개 |
| `trendshift` | `trendshift-handler.ts` | `{ period: 'weekly' \| 'monthly' \| 'yearly', language? }` | Trendshift 기간·언어별 순위표. RSC 데이터를 읽고, 실패하면 JSON-LD |
| `indiehackers` | `indiehackers-handler.ts` | `{}` | Indie Hackers 지난주 인기글 HTML |
| `anthropic-news` | `anthropic-news-handler.ts` | `{}` | Anthropic 뉴스 목록 HTML |
| `claude-changelog` | `claude-changelog-handler.ts` | `{}` | Claude 변경 로그 한국어 목록 HTML. Claude Code·Claude Platform만 |
| `wanted` | `wanted-handler.ts` | `{ jobIds }` | 원티드 개발 직군 신입 공고 목록 API. 직무 ID 여러 개를 페이지 끝까지 |
| `jumpit` | `jumpit-handler.ts` | `{}` | 점핏 서버/백엔드 신입 공고 JSON API |
| `saramin` | `saramin-handler.ts` | `{}` | 사람인 "백엔드" 신입 검색 결과 HTML |
| `linkareer` | `linkareer-handler.ts` | `{}` | 링커리어 백엔드 신입 공고 GraphQL |
| `producthunt` | `producthunt-handler.ts` | `{ period: 'weekly' \| 'monthly' \| 'yearly' }` | Product Hunt 공식 GraphQL API. 이번 주·달·해 Featured 제품의 추천수 순위. 토큰이 필요하다 |
| `starhistory` | `starhistory-handler.ts` | `{}` | Star History 홈의 주간 급상승 저장소 20개. HTML 순위표를 파싱한다. 정보원이 주 1회만 바뀌어 주기를 7일로 둔다 |
| `wevity` | `wevity-handler.ts` | `{}` | 위비티 공모전 목록 HTML 3페이지. 페이지 사이에 2초를 쉰다 |
| `linkareer-contest` | `linkareer-contest-handler.ts` | `{}` | 링커리어 진행 중 공모전 GraphQL(`activityTypeID=3`) 최신 100개 |
| `dacon` | `dacon-handler.ts` | `{}` | DACON 경진대회 목록 JSON API 첫 페이지(최신 15개) |
| `devevent` | `devevent-handler.ts` | `{}` | Dev Event 해커톤·공모전 페이지의 Next.js JSON |
| `aifactory` | `aifactory-handler.ts` | `{}` | AI Factory 경진대회 목록의 Next.js RSC |
| `allforyoung` | `allforyoung-handler.ts` | `{}` | 요즘것들 IT/AI/데이터 공모전 목록과 접수 일정 JSON API |

RSS가 없는 사이트는 RSSHub 라우트(`lib/routes/<site>/`)를 열어 **어떤 주소를 호출하는지만** 참고한다.
RSSHub는 AGPL-3.0이므로 코드를 복사하지 않는다(ADR-0006). 공식 RSS가 있으면 RSSHub를 거치지 말고 그것을 쓴다.

## 4. [A] 기존 Handler로 Feed 추가

**고칠 파일은 `apps/backend/src/feed-definitions.ts` 하나다. DB는 직접 건드리지 않는다.**

```ts
export const feedDefinitions: FeedDefinition[] = [
  // ... 기존 Feed
  {
    id: 'openai-news',              // 영구 식별자. 한 번 정하면 바꾸지 않는다
    title: 'OpenAI News',           // 화면 왼쪽 목록에 보이는 이름
    handler: 'rss',                 // apps/backend/src/collector/handlers/index.ts에 등록된 이름
    params: { url: 'https://openai.com/news/rss.xml' },  // handler에 맞지 않으면 컴파일 오류
    intervalMinutes: 120,           // 처음 만들 때의 수집 주기(분)
    // allowEmpty: true,            // 새 글이 원래 드물어 0건이 정상인 Feed만
    // publishedSince: '2026-01-01', // 과거 글 전체를 한꺼번에 주는 정보원만. 이보다 먼저 게시된 항목은 저장하지 않는다
    // scheduledExternally: true,   // VPS가 아니라 외부(맥)가 next_run_at을 바꿔 수집을 깨우는 Feed만(ADR-0014). 관리 화면이 주기 편집·일시정지를 막는다
  },
];
```

- `id`: 소문자와 `-`로 짓는다. 바꾸면 기존 Entry와 연결이 끊긴 **새 Feed**가 된다.
- 코드에서 선언을 찾거나 종류를 판정할 때는 `feed-definitions.ts`의 `findFeedDefinition(id)`와 `feedKind(definition)`만 쓴다. `feedDefinitions.find(…)`나 `definition.kind ?? 'standard'`을 직접 쓰지 않는다.
  선언에 없는 id(DB에만 남은 Feed)를 어떻게 다룰지는 라우트마다 정한다(관리 API는 404, 목록 API는 건너뜀, Entry는 id를 이름 대신 표시).
- `intervalMinutes`: Feed를 **처음 DB에 넣을 때만** 쓰인다. 이후 주기는 DB 값이 원본이다(7장 참고).
- 화면 왼쪽 목록에서 새 Feed는 Standard 또는 Ranked 목록의 끝에 배열 순서대로 붙는다. 사용자가 순서를 바꾼 뒤에는 저장된 순서가 우선한다(ADR-0016).

### 한 정보원이 기간·언어별 목록을 여러 개 주면: Feed Group

변형(주간·월간, 언어별) 하나마다 Feed를 따로 선언하고, 화면에서는 Feed Group으로 한 줄에 묶는다(ADR-0010).

1. `feedGroupDefinitions`에 Group과 축을 선언한다. Standard Feed의 Group은 첫 번째 축이 가운데 위쪽 탭, 나머지 축이 드롭다운이 된다. Ranked Feed의 Group은 모든 축이 비교표 위의 선택 줄이 된다(ADR-0021). `values` 순서가 탭·선택지 순서다.
2. 각 Feed 선언에 `group: { id: '<Group id>', variant: { <축 key>: '<값>' } }`을 넣는다. 모든 축의 값을 빠짐없이 적는다.
3. 한 Group의 Feed는 종류(`kind`)가 같아야 한다. `feed-definitions.test.ts`가 축·값·종류가 어긋나면 실패한다.
4. Bookmark 목록처럼 Feed 이름이 따로 보이는 곳이 있으므로 `title`에는 변형까지 적는다(`Trendshift 주간 · Python`).

변형이 많으면 Trendshift처럼 기간 × 언어 목록에서 선언을 만들어 펼친다(`makeTrendshiftFeedDefinitions`). id는 한 번 정하면 바꾸지 않는다.

### 과거 글 전체를 한꺼번에 주는 정보원이면: 게시일 하한

RSS나 API가 몇 년 치 글·모델 전체를 매번 준다면(OpenAI News, OpenRouter) 첫 수집 때 그 전부가 안 읽음으로 쌓인다.
이때만 `publishedSince: 'YYYY-MM-DD'`(UTC)를 선언한다. 수집 코어가 그보다 먼저 게시된 항목을 버린다. 게시 시각이 없는 항목은 버리지 않는다.

- Handler는 고치지 않는다. 거르는 것은 저장 정책이라 코어의 일이다(ADR-0006).
- 몇 주 전 게시일이 섞여 오는 정보원(Product Hunt)에는 쓰지 않는다. 오늘 처음 나타난 옛 글도 오늘의 새 Entry다(GLOSSARY.md First Seen).
- 이미 저장된 옛 Entry는 선언만으로 지워지지 않는다. 지우려면 마이그레이션을 쓴다(`drizzle/0004_remove_entries_before_published_since.sql` 참고).

### 공모전의 한국 날짜 하한

모집 Feed에서 한국 날짜로 최초 수집 범위를 제한하려면 `contestSince`에 시작일을 포함한 `YYYY-MM-DD`를 적는다.
코어는 등록 시각(`publishedAt`)을 한국 자정과 비교한다. 등록 시각이 없을 때는 `extra.startDate`(접수 시작일)를 사용하며 둘 다 없으면 저장하지 않는다.
마감 달력은 `extra.deadline`(접수 마감)만 사용한다. 대회 일정만 제공되면 `extra.eventStartDate`와 `extra.eventEndDate`로 구분한다.

### 순위표를 주는 정보원이면: Ranked Feed

정보원이 인기순·트렌드 순위를 주고, 그 순위가 수집할 때마다 바뀐다면 Ranked Feed로 선언한다(ADR-0009).

```ts
  {
    id: 'hn-best',
    title: 'Hacker News Best',
    handler: 'hackernews',
    params: { section: 'best' },
    intervalMinutes: 360,           // 순위표를 얼마나 자주 새로 받을지
    kind: 'ranked',
    rankLimit: 100,                 // 처음 만들 때 가져올 순위 수. 이후에는 DB feed.rank_limit이 원본
  },
```

- 정보원이 준 목록 순서가 그대로 Rank다. Handler는 순서를 바꾸지 않는다(점수로 다시 정렬하지 않는다).
- 개수가 정해져 있는 정보원(Trendshift 25개 등)도 `rankLimit`은 적는다. 코어가 그 개수로 자를 뿐이다.
- 끝난 기간의 확정 목록(지난주 인기 논문 등)은 순위가 바뀌지 않으므로 Standard Feed로 둔다.
- Ranked Feed에는 Read Cursor가 없다. 왼쪽 목록에는 안 읽음 수 대신 새것 점을 찍는다(ADR-0021·0022).

수집기가 시작할 때 DB에 없는 Feed만 `feed` 테이블에 넣는다(`insertMissingFeeds`). 그래서 DB 작업이 필요 없다.
막 추가한 Feed의 `next_run_at`은 "지금"이라서 수집기가 곧바로 첫 수집을 한다.

## 5. [B] 새 Handler 작성

### 5-1. Handler 파일

`apps/backend/src/collector/handlers/<이름>-handler.ts`를 만든다. 아래는 JSON API를 가정한 예시다. 필드 이름은 실제 응답을 보고 맞춘다.

```ts
/** Example 사이트의 인기 글 목록을 공개 JSON API로 가져오는 Handler. */
import { defineHandler } from './define-handler.ts';

/** API 응답 중 쓰는 필드. 응답 전체를 타입으로 옮기지 않는다. */
type ExampleStory = { id: string; title: string; url: string; created_at: string; score: number };

export const exampleHandler = defineHandler<{ period: 'day' | 'week' }>({
  async fetchEntries({ period }, { httpClient }) {
    // 주입받은 httpClient만 쓴다. 타임아웃·재시도는 이미 걸려 있다.
    const stories = await httpClient<ExampleStory[]>(`https://example.com/api/top.json?period=${period}`);
    return stories.map((story) => ({
      url: story.url,
      title: story.title,
      externalId: story.id,
      publishedAt: new Date(story.created_at),
      metrics: { score: story.score },   // 수집마다 바뀌는 값
      raw: story,
    }));
  },
});
```

지킬 것:

- 파라미터 타입(`defineHandler<{ … }>`)을 반드시 선언한다. Feed 선언이 이 타입으로 검사된다.
- HTML은 `httpClient(url, { responseType: 'text' })`로 받아 `cheerio`로 파싱한다.
  파싱은 `parse…Page(html)` 함수로 따로 export해서 HTML 조각으로 테스트한다(`indiehackers-handler.ts` 참고).
  페이지에 JSON-LD나 내장 JSON이 있으면 클래스 이름 대신 그것을 읽는다(`trendshift-handler.ts`). 화면 구조가 바뀌어도 덜 깨진다.
  RSS·Atom 문자열은 `rss-parser`의 `parseString`을 쓴다(`rss-handler.ts` 참고).
- 순위 목록(트렌드, 주간 인기)은 "끝난 기간"을 가져오면 몇 번을 수집해도 결과가 같다
  (`huggingface-papers-handler.ts`, `indiehackers-handler.ts`). 이런 Feed는 Standard Feed로 둔다.
  진행 중인 순위를 가져오는 Feed는 Ranked Feed로 선언하고, 순위를 정보원이 준 순서 그대로 돌려준다.
  요청 수가 개수에 비례하면(항목별 조회) context의 `rankLimit`만큼만 요청한다(`hackernews-handler.ts`).
- 요청을 여러 번 보내도 된다(목록 조회 → 항목별 조회 등). 병렬로 보낼 때는 개수에 상한을 둔다.
- 제목이나 링크가 없는 항목은 걸러서 버린다. 예외를 던지면 Fetch Attempt 전체가 실패한다.
- 예외는 잡지 않는다. 정보원이 실패하면 그대로 던지면 코어가 `failed`로 기록한다.

### 5-2. 등록

`apps/backend/src/collector/handlers/index.ts`에 한 줄을 추가한다. 디렉터리를 스캔하지 않으므로 이 줄이 없으면 쓸 수 없다.

```ts
import { exampleHandler } from './example-handler.ts';

export const handlers = {
  rss: rssHandler,
  hackernews: hackernewsHandler,
  example: exampleHandler,   // ← 이 이름이 Feed 선언의 handler 값이 된다
};
```

### 5-3. 테스트

Handler 옆에 `<이름>-handler.test.ts`를 두고, 가짜 HTTP 클라이언트로 응답 → EntryDraft 변환을 검사한다.
네트워크 없이 돌아야 한다. `hackernews-handler.test.ts`가 본보기다.

```ts
import { expect, it } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { exampleHandler } from './example-handler.ts';

it('응답을 EntryDraft로 바꾼다', async () => {
  const httpClient = (async () => [
    { id: 'a1', title: '글', url: 'https://example.com/a1', created_at: '2026-09-22T10:00:00Z', score: 7 },
  ]) as unknown as HttpClient;
  const drafts = await exampleHandler.fetchEntries({ period: 'day' }, { httpClient });
  expect(drafts[0]).toMatchObject({ url: 'https://example.com/a1', externalId: 'a1', metrics: { score: 7 } });
});
```

그다음 4장처럼 `apps/backend/src/feed-definitions.ts`에 Feed를 선언한다.

## 6. 확인하기

모든 명령은 저장소 루트에서 실행한다. 로컬 스택이 떠 있어야 한다.

```bash
docker compose -f compose.yml -f compose.local.yml up -d --build
```

로컬에서는 `apps/backend/src/`를 고치면 collector가 자동으로 재시작되며 새 Feed를 DB에 넣고 곧바로 수집한다.

### 6-1. 코드 검사

```bash
npm run typecheck   # Feed 선언의 params가 handler와 맞는지까지 검사된다
npm test            # 단위 테스트 (새 Handler 테스트 포함)
npm run test:db     # DB 통합 테스트 (컨테이너에서 실행)
```

### 6-2. 한 번 수집해 보기

```bash
docker compose -f compose.yml -f compose.local.yml run --rm collector node src/collector/main.ts --once openai-news
```

`[openai-news] 새 Entry N건`이 나오면 성공이다. 한 번 더 실행하면 `0건`이어야 한다(중복 방어).
`실패`가 나오면 6-3의 쿼리로 오류 메시지를 본다.

### 6-3. DB에서 상태 보기

```bash
docker compose -f compose.yml -f compose.local.yml exec postgres \
  psql -U signal_archive -d signal_archive
```

```sql
-- Feed의 현재 상태: 주기, 다음 실행, 연속 실패
select id, interval_minutes, next_run_at, consecutive_failures from feed where id = 'openai-news';

-- 최근 Fetch Attempt: 언제, 어떤 결과, 몇 건, 무슨 오류
select status, started_at, finished_at, inserted_entry_count, error_message
from fetch_attempt where feed_id = 'openai-news' order by id desc limit 10;

-- 저장된 Entry가 제대로 들어왔는지
select id, title, url, published_at, dedup_key, extra
from entry where feed_id = 'openai-news' order by id desc limit 5;

-- (Ranked Feed) 최신 Rank Snapshot: 순위, 제목, 그때의 수치
select s.rank, e.title, s.metrics
from rank_snapshot s join entry e on e.id = s.entry_id
where s.fetch_attempt_id = (select max(fetch_attempt_id) from rank_snapshot s2 join entry e2 on e2.id = s2.entry_id where e2.feed_id = 'hn-best')
order by s.rank limit 10;
```

확인할 점:

- `dedup_key`가 `ext:…`로 시작하는지. `url:…`이면 `externalId`를 못 채운 것이다(정보원이 ID를 안 주면 정상).
- `title`, `url`, `published_at`이 비어 있지 않은지.
- `extra`에 화면에 보일 값이 들어 있는지.
- (Ranked Feed) `--once`를 두 번 실행하면 Snapshot이 두 개 생기고, 두 번째에도 순위 수만큼 행이 들어가는지.

### 6-4. 화면에서 보기

`http://localhost:8000`(또는 `.env`의 `APP_PORT`)을 연다. 왼쪽 목록에 새 Feed가 안 읽음 수와 함께 보여야 한다.
Ranked Feed는 순위표로 열리고, 목록에는 속이 빈 NEW 알약이 뜬다.
연속 실패가 있으면 이름 옆에 ⚠와 횟수가 뜨고, 마우스를 올리면 다음 시도 시각이 보인다.

## 7. 운영 중에 하는 일

| 하고 싶은 것 | 방법 |
|---|---|
| 수집 주기 바꾸기 | `관리` 화면에서 분 단위 주기를 저장한다. 다음 실행 시각도 기존 백오프 규칙으로 다시 계산한다. 코드의 `intervalMinutes`를 바꿔도 이미 있는 Feed에는 반영되지 않는다 |
| Ranked Feed가 가져올 순위 수 바꾸기 | `update feed set rank_limit = 50 where id = 'hn-best';` 다음 수집부터 적용된다. 재배포가 필요 없다. 늘리면 늘어난 순위만큼 NEW가, 줄이면 그만큼 빠짐이 한 번 뜬다 |
| Standard Feed를 Ranked Feed로 바꾸기 | 선언에 `kind: 'ranked'`와 `rankLimit`을 넣는다. 비어 있던 `rank_limit`은 수집기가 시작할 때 선언 값으로 채운다. 주기는 DB에서 따로 바꾼다 |
| 지금 바로 다시 수집 | `관리` 화면의 `지금 수집 요청`. 기존 collector가 순서대로 처리한다. 일시정지 중에도 가능하다. 개발용 `--once`는 6-2 참고 |
| 자동 수집 잠시 쉬기·재개 | `관리` 화면의 `일시정지`·`재개`. 진행 중 수집은 마치며 재개하면 한 번 수집한다. `scheduledExternally`가 선언된 Feed(원티드)는 조회·수동 요청만 지원한다 |
| Feed 그만 받기 | `feed-definitions.ts`에서 선언을 뺀다. 수집과 화면 표시가 멈추고 데이터는 남는다 |
| Feed 다시 받기 | 같은 `id`로 선언을 되살린다. 기존 Entry와 읽음 상태가 이어진다 |
| 망가진 Feed 찾기 | `관리` 화면의 연속 실패 수와 해당 Feed의 수집 이력·오류 상세를 확인한다 |

모든 환경(로컬·운영)에 같이 적용해야 하는 운영 값 변경은 손으로 SQL을 치지 말고 **데이터 마이그레이션**으로 남긴다.
Standard Feed를 Ranked Feed로 바꾸면서 주기도 바꾸는 경우가 여기에 해당한다(`apps/backend/drizzle/0002_ranked_feed_interval.sql` 참고).

1. `apps/backend`에서 `npx drizzle-kit generate --custom --name <무엇을 바꾸는지>`로 빈 마이그레이션을 만든다.
2. `update` 문을 쓰되, **이전 값일 때만** 바꾸는 조건을 붙인다(`… and interval_minutes = 60`). 운영 중에 따로 정한 값을 덮어쓰지 않기 위해서다(ADR-0004).
3. 새 DB에서는 Feed 행이 아직 없어 0건이 바뀐다. 그래서 선언의 값도 같이 바꿔 둔다.

한 환경에서만 조정하는 운영 값은 관리자 화면에서 바꾼다. Ranked Feed의 순위 수처럼 화면에서 제공하지 않는 값은 SQL로 바꾼다.
상주 수집기가 실행 중이면 별도의 `--once` 프로세스보다 관리자 화면의 수동 요청을 사용한다.

**하지 말 것**

- Feed `id` 바꾸기: 새 Feed가 되고 기존 Entry와 읽음 상태가 끊긴다.
- `entry`나 `feed`에 손으로 INSERT하기: Feed 등록은 수집기가 하고, Entry는 Fetch Attempt로만 들어온다.

## 8. DB 스키마를 바꿔야 할 때

보통은 필요 없다. Feed 고유 필드는 `extra`와 `metrics`에, 원본은 `raw`에 넣는다(ADR-0003).
**모든 Feed에 공통인** 새 필드가 생겼을 때만 스키마를 바꾼다.

1. `apps/backend/src/db/schema.ts`를 고친다.
2. `npm run db:generate`로 `apps/backend/drizzle/`에 마이그레이션 SQL을 만든다. 생성된 SQL을 읽어 보고 커밋한다.
3. `docker compose -f compose.yml -f compose.local.yml up -d --build`를 실행하면 `migrate` 컨테이너가 먼저 적용한다.
4. 화면에 내보내야 하면 `apps/backend/src/server/entry-view.ts`의 `entryViewColumns`와 `packages/api-types/src/index.ts`의 `EntryView`에 추가한다.

## 9. 문제 해결

| 증상 | 원인과 조치 |
|---|---|
| `Handler가 0건을 돌려줬습니다` | 정보원 구조가 바뀌어 파싱이 빈 목록을 냈을 가능성이 크다. 응답을 직접 받아 보고 Handler를 고친다. 원래 새 글이 드문 Feed면 `allowEmpty: true` |
| `FetchError … 404` / `403` | 주소가 바뀌었거나 봇을 막는다. 4xx는 재시도하지 않는다. 주소를 확인하거나 요청 헤더를 넘긴다(`httpClient(url, { headers })`) |
| 같은 글이 계속 새 Entry로 들어온다 | `externalId`가 매번 바뀌거나 비어 있고 URL에 매번 다른 값이 붙는다. 안정적인 ID를 `externalId`로 넣는다 |
| 화면에서 순서가 이상하다 | Standard Feed의 정렬은 처음 수집한 순서다. 한 번에 들어온 항목끼리는 `publishedAt`순이다. `publishedAt`이 빠졌는지 확인한다. Ranked Feed는 Handler가 돌려준 순서가 순위다 |
| 선언했는데 목록에 안 보인다 | collector가 재시작되지 않아 DB에 안 들어갔다. `docker compose … restart collector` 또는 `--once`를 한 번 실행한다 |

## 체크리스트

- [ ] RSS·기존 Handler로 되는지 먼저 확인했다
- [ ] (새 Handler라면) 파일 작성, `handlers/index.ts` 등록, 테스트 추가
- [ ] `apps/backend/src/feed-definitions.ts`에 `id`(영구), `title`, `handler`, `params`, `intervalMinutes` 선언
- [ ] 순위표를 주는 정보원이면 `kind: 'ranked'`와 `rankLimit`, 바뀌는 수치는 `metrics`에
- [ ] `npm run typecheck`, `npm test`, `npm run test:db` 통과
- [ ] `--once`로 N건 저장, 한 번 더 실행해 0건 확인
- [ ] DB에서 `dedup_key`, `title`, `url`, `published_at`, `extra` 확인
- [ ] 과거 글 전체를 한꺼번에 주는 정보원이면 `publishedSince`
- [ ] 글이 아닌 Feed(저장소, 모델, 논문, 릴리스, 채용·공모전)면 `apps/web/src/feed/feed-presentation.ts`의 표에 카드 종류를 적음. 채용·공모전의 `job`은 Feed View도 정한다
- [ ] 원문 페이지가 본문이 아니라 제품·대시보드 화면이면 `apps/web/src/feed/feed-presentation.ts`의 같은 표에 `readerUnavailable`로 적어 읽기 버튼을 비활성으로 둠(ADR-0011). 표의 id가 backend 선언에 있는지는 `feed-presentation.test.ts`가 검사한다
- [ ] 화면 왼쪽 목록에 보이고, Entry를 누르면 오른쪽에 펼쳐지며, 읽기 버튼으로 본문이 보임
- [ ] [docs/feeds.md](../feeds.md)에 이 Feed의 출처·가져오는 방식·주기·새 Entry가 생기는 때를 적음
