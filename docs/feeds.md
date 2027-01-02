# 등록된 Feed

코드에 등록한 Feed 목록이다. 관리 화면에서 완전 삭제한 Feed는 이 목록에 있어도 다시 수집하지 않는다. 실제 선언은 [`apps/backend/src/feed-definitions.ts`](../apps/backend/src/feed-definitions.ts)에 있다.
Feed를 추가하거나 빼거나 파라미터를 바꾸면 이 문서도 같이 고친다.

- **종류**: Standard은 새 Entry를 쌓아 시간순으로 읽고, Ranked는 수집할 때마다 순위표(Rank Snapshot)를 남겨 직전 수집과 비교한 순위 변동으로 본다(ADR-0009).
- **주기**와 Ranked Feed의 **순위 수**는 처음 등록할 때의 값이다. 운영 중에 DB에서 바꿨다면 DB 값이 우선한다
  ([Feed 선언과 초기값](./guides/adding-a-feed.md#1-feed-선언과-초기값) 참고).
- **본문 미리 수집**은 처음 등록할 때 GeekNews, OpenAI News, OpenAI 개발자 블로그, Claude 변경 로그, claude.dev 블로그, Claude Articles, Higgsfield 블로그와
  원문 추출이 확인된 기술 블로그 8곳(토스 테크·라인·카카오페이·AWS 코리아·Cloudflare·Meta Engineering·Vercel·Stripe)에서만 켜 둔다.
  관리 화면에서 설정을 바꾸면 DB 값이 우선한다. 일시정지 중에는 수집하지 않으며 원티드와 원문 읽기 미지원 Feed는 켤 수 없다.
  최근 글과 재시도를 우선하고 과거 미수집 글은 한 턴에 최대 한 건씩 가져온다. 수집 대상과 저장본 응답 기준은 [ADR-0023](./adr/0023-prefetch-entry-content.md)을 따른다.
- **새 Entry가 생기는 때**는 수집한 목록에 이전에 없던 항목이 나타난 때다. 같은 항목은 한 Feed 안에서 한 번만 저장된다(ADR-0002).
- **첫 수집**은 로컬에서 처음 수집했을 때(2026-09-28, Trendshift는 2026-09-29) 저장된 건수다. HN은 그 전부터 수집하던 것이라 비워 둔다.
- **Feed Group**: 한 정보원의 여러 Feed는 화면 왼쪽에서 한 줄로 묶이고, 가운데 위쪽 탭·드롭다운으로 고른다(ADR-0010).
  지금 Group은 Hacker News(Best·Show), Trendshift(기간 × 언어 9개), HelloGitHub 순위(기간 × 언어 8개), 원티드(직무군 6개) 넷이다.
- **Feed View**: 화면은 Ranked Feed를 순위로, 채용 공고·공모전을 모집으로, 나머지 Standard Feed를 읽을거리로 나눈다(ADR-0021). 순위 변동은 사용자가 지난번에 본 순위표와 비교한다(ADR-0022).

## 한눈에 보기

| Feed | 무엇 | 종류 | 가져오는 방식 | 주기 | 첫 수집 |
|---|---|---|---|---|---|
| Hacker News Best | HN 추천 상위 글 100개 | Ranked | 공식 API | 6시간 | – |
| Show HN | HN에 직접 만든 것을 소개하는 글 60개 | Ranked | 공식 API | 6시간 | – |
| GeekNews | 한국어 개발·기술 뉴스 | Standard | 공식 RSS | 1시간 | 50 |
| Product Hunt 인기 (주간·월간·연간) | 이번 주·달·해에 Featured에 오른 제품의 추천수 상위 30개 | Ranked | 공식 GraphQL API | 6시간·12시간·1일 | 30씩 |
| OpenAI News | OpenAI 공지·연구·사례 | Standard | 공식 RSS | 6시간 | 1230 |
| Codex Reset | Codex 한도 초기화 예고·완료, 초기화권 | Standard | 비공식 공개 JSON API | 5분 | 111 |
| OpenAI 개발자 블로그 | Codex·API 개발 사례와 기술 해설 | Standard | 한국어 HTML 목록·공식 Markdown 본문 | 6시간 | 3 |
| OpenRouter 새 모델 | OpenRouter에 추가된 LLM 모델 | Standard | 공개 API | 6시간 | 458 |
| Hugging Face 주간 인기 논문 | 지난주 추천수 상위 AI 논문 30편 | Standard | 공개 API | 12시간 | 30 |
| HelloGitHub | 사람이 골라 소개하는 오픈소스 저장소 | Standard | 공개 API | 1일 | 20 |
| dev.to 주간 인기글 | 최근 7일 반응 상위 개발 글 60개 | Ranked | 공개 API | 6시간 | 30 |
| Trendshift 주간 (전체·TypeScript·Python) | 이번 주 Trendshift 점수 상위 GitHub 저장소 25개 | Ranked | HTML 안의 RSC 데이터 | 6시간 | 25씩 |
| Trendshift 월간 (전체·TypeScript·Python) | 이번 달 점수 상위 저장소 25개 | Ranked | HTML 안의 RSC 데이터 | 12시간 | 25씩 |
| Trendshift 연간 (전체·TypeScript·Python) | 올해 점수 상위 저장소 25개 | Ranked | HTML 안의 RSC 데이터 | 1일 | 25씩 |
| Star History 주간 급상승 | 이번 주 GitHub 스타가 가장 많이 늘어난 저장소 20개 | Ranked | HTML 파싱 | 7일 | 20 |
| HelloGitHub 월간 (전체·Python·JavaScript·Rust) | 최신 월간호에서 언어별로 고른 저장소 40개까지 | Ranked | 공개 API | 1일 | – |
| HelloGitHub 연간 (전체·Python·JavaScript·Rust) | 올해 소개된 저장소를 HelloGitHub 순서대로 40개까지 | Ranked | 공개 API | 3일 | – |
| Claude 변경 로그 | Claude Code·Claude Platform의 새 기능과 지원 중단 (한국어) | Standard | HTML 파싱 | 6시간 | – |
| claude.dev 블로그 | Anthropic 개발자가 쓰는 Claude 활용·개발 글 | Standard | 공식 RSS | 12시간 | – |
| Claude Articles | Claude 제품 소식·활용법·도입 사례 | Standard | 공식 RSS | 12시간 | – |
| Higgsfield 블로그 | Higgsfield 커뮤니티 인기 급상승 AI 영상 제작 블로그 | Standard | HTML 안의 TanStack Router 데이터 | 6시간 | – |
| Google DeepMind 블로그 | Google DeepMind 신규 모델·프론티어 AI 연구 발표 | Standard | 공식 RSS | 6시간 | – |
| Google AI 블로그 | Google 공식 블로그의 AI 제품·기능·개발자 도구 발표 | Standard | 공식 RSS | 6시간 | – |
| Google 제품·플랫폼 블로그 | Search·Chrome·Android·Pixel·Fitbit 등 제품·플랫폼 소식 | Standard | 공식 RSS | 6시간 | – |
| Google Research 블로그 | Google Research 논문·알고리즘·기초 연구 해설 | Standard | 공식 RSS | 12시간 | – |
| Google Developers 블로그 | Gemini·ADK·A2A·LiteRT 등 Google 개발자 기술 블로그 | Standard | 공식 RSS | 6시간 | – |
| Google Cloud 개발자 블로그 | Google Cloud 개발자·실무자용 인프라·백엔드·AI 아키텍처 글 | Standard | 공식 RSS | 6시간 | – |
| 국내 기업 기술 블로그 10곳 | 토스·우아한형제들·네이버 D2·카카오·당근·라인·카카오페이·AWS 코리아·삼성전자·무신사 기술 블로그 | Standard | 공식 RSS·Atom | 12시간 | – |
| 글로벌 기술 블로그 4곳 | Cloudflare·Meta Engineering·Vercel(`/blog/` 필터)·Stripe 기술 블로그 | Standard | 공식 RSS·Atom | 12시간 | – |
| 원티드 신입 (백엔드·웹·프론트·AI·데이터·인프라·QA·앱) | 개발 직군 신입 지원 가능 공고, 직무군별 Feed 6개 | Standard | 사이트 내부 JSON API | 12시간 | – |
| 점핏 백엔드 신입 | 서버/백엔드 신입 공고 | Standard | 사이트 내부 JSON API | 6시간 | – |
| 사람인 백엔드 신입 | "백엔드" 검색 신입 공고 중 백엔드/서버개발 직무 | Standard | HTML 파싱 | 6시간 | – |
| 링커리어 백엔드 신입 | 백엔드/서버개발 신입 채용 공고 | Standard | 사이트 내부 GraphQL API | 6시간 | – |
| 위비티 공모전 | 위비티 전체 분야 공모전 | Standard | HTML 파싱(목록 3페이지) | 1일 | 45 |
| 링커리어 공모전 | 링커리어 진행 중 공모전 | Standard | 사이트 내부 GraphQL API | 1일 | 100 |
| DACON 경진대회 | DACON AI·데이터 경진대회·해커톤 | Standard | 사이트 내부 JSON API | 1일 | 15 |
| Dev Event 해커톤·공모전 | 개발·AI 대회와 게임잼 | Standard | HTML 내장 JSON | 1일 | 23 |
| AI Factory 경진대회 | AI 경진대회와 트랙별 공고 | Standard | HTML 내장 RSC | 1일 | 3 |
| 요즘것들 IT/AI/데이터 공모전 | IT/AI/데이터 태그 공모전 | Standard | 목록·상세 JSON API | 1일 | 11 |

## Feed별 설명

### 개발·기술 뉴스

**Hacker News Best** (`hn-best`, Ranked)
- 출처: [news.ycombinator.com/best](https://news.ycombinator.com/best)
- 가져오기: 공식 API(`hacker-news.firebaseio.com/v0/beststories.json`)로 상위 `rank_limit`개(처음 100)를 가져온다. 목록은 최대 약 200개이고 글마다 요청이 하나씩 나간다.
- 순위: best는 최근 며칠 동안 표를 많이 받은 글을 계속 다시 계산한 목록이라 하루 안에서도 순서가 바뀐다.
- 새 Entry: 상위 `rank_limit`위 안에 처음 들어온 글. 그 밖에서 올라왔다 사라진 글은 놓친다.
- 화면: 순위표. 순위 변동, NEW·재진입, 최신 점수와 직전 대비 증감, 댓글 수를 보여 준다. 댓글 수를 누르면 HN 토론 페이지로 간다.

**Show HN** (`hn-show`, Ranked)
- 출처: [news.ycombinator.com/show](https://news.ycombinator.com/show)
- 나머지는 Hacker News Best와 같다(API 목록 `showstories.json`, 처음 60개).

**GeekNews** (`geeknews`)
- 출처: [news.hada.io](https://news.hada.io)
- 가져오기: 공식 RSS `https://news.hada.io/rss/news`. 최근 50건이 온다.
- 새 Entry: GeekNews에 새로 올라온 글. 요약에 원문 요약 문단이 들어간다.

**dev.to 주간 인기글** (`devto-top-week`, Ranked)
- 출처: [dev.to/top/week](https://dev.to/top/week)
- 가져오기: 공개 API `https://dev.to/api/articles?top=7&per_page=<rank_limit>`(처음 60)
- 새 Entry: 최근 7일 반응 상위 `rank_limit`개에 처음 든 글. 주기마다 순위가 바뀌므로 한 주 동안 조금씩 들어온다.
- 화면: 순위표. 반응 수(▲)와 직전 대비 증감, 댓글 수를 보여 준다.

### 제품·오픈소스

**Product Hunt 인기** (Feed Group, Ranked Feed 3개)
- Feed: 기간(`weekly`·`monthly`·`yearly`). id는 `producthunt-<기간>`이다. 일간은 수집하지 않는다.
- 출처: [producthunt.com](https://www.producthunt.com). 사이트의 "Best of Product Hunt" 리더보드와 같은 순서다.
- 가져오기: 공식 GraphQL API(`https://api.producthunt.com/v2/api/graphql`)의 `posts(featured: true, order: VOTES, postedAfter: 기간 시작)`. 30개가 온다.
  `order: RANKING`은 일간 순위라 쓰지 않는다. 기간은 미국 태평양 시간 0시(UTC 07:00)에 시작하고 주는 월요일에 시작한다.
- 인증: 앱의 API Key·Secret으로 client credentials 토큰을 받는다(`PRODUCT_HUNT_CLIENT_ID`, `PRODUCT_HUNT_CLIENT_SECRET`). 복잡도 한도는 15분에 6250점이다.
- 참고: 이 API는 비상업 용도만 허용하고 출처 표기를 요청한다.

**Trendshift** (Feed Group, Ranked Feed 9개)
- Feed: 기간(`weekly`·`monthly`·`yearly`) × 언어(전체·TypeScript·Python).
  id는 `trendshift-<기간>`(전체 언어)과 `trendshift-<기간>-<언어 소문자>`다(`trendshift-weekly`, `trendshift-yearly-python`).
- 출처: [trendshift.io/weekly](https://trendshift.io/weekly), `/monthly`, `/yearly`. 언어는 `?language=TypeScript`처럼 붙인다.
- 가져오기: 페이지 HTML에 들어 있는 Next.js RSC 데이터(`self.__next_f.push`)의 `initialData`를 읽는다. 25개가 온다.
  순위, Trendshift 점수, 그 기간에 늘어난 스타, 전체 스타·포크, 설명, 태그가 여기에만 있다.
  RSC 데이터를 읽지 못하면 schema.org `ItemList`(JSON-LD)로 순위와 저장소만 읽고 수집기 로그에 `[trendshift] … JSON-LD로 읽었다`를 남긴다.
  그 회차의 Rank Snapshot에는 수치가 없어 화면에 순위 변동만 보인다. 경고가 보이면 Handler를 고친다.
- 순위: GitHub Trending과 다른, Trendshift 자체 점수 순위다. 주간은 월요일(UTC), 월간은 매달 1일, 연간은 1월 1일에 새 기간이 시작된다.
- 새 Entry: 순위에 처음 오른 저장소. **기간이 바뀐 뒤 첫 수집에서는 순위표 대부분이 한꺼번에 NEW로 뜬다.** 고장이 아니라 새 기간의 순위표라서다.
- 주기: 기간이 길수록 순위가 천천히 바뀌어 주간 6시간, 월간 12시간, 연간 1일로 둔다.
- 참고: 일간(첫 화면)은 수집하지 않는다. 링크는 GitHub 저장소로 가고, Trendshift 저장소 페이지 주소·언어·태그는 `extra`에, 점수·스타·포크는 `metrics`에 저장한다.
  예전의 `github-trending-daily`(GitHub Trending 일간)와 `trendshift`(Trendshift 첫 화면) Feed는 2026-09-29에 이 Feed들로 바꾸면서 지웠다(마이그레이션 `0003`).
- 화면: 저장소 카드의 순위표. 언어, 전체 스타, 그 기간에 늘어난 스타와 직전 대비 증감, 포크, 태그를 보여 준다.

**Star History 주간 급상승** (`starhistory-weekly`, Ranked)
- 출처: [star-history.com](https://www.star-history.com) 홈의 주간 순위표
- 가져오기: 공식 API가 없어서 홈 HTML에 미리 그려진 순위표(`ol > li`)를 파싱한다. 20개가 온다. 정확한 `owner/repo`와 증가 스타(`+8,835`)는 줄마다 마우스 올림 설명에 있다.
  순위표를 찾지 못하거나 한 줄의 형식이 다르면 실패로 남긴다. 클래스 이름은 Tailwind 유틸리티라 읽지 않는다.
- 순위: 그 주(월~일 기간, 화면에 `Updated Sep 29, 2026 – Oct 5, 2026`처럼 적힌다)에 늘어난 스타 수 순서다. 주 1회만 바뀐다.
- 주기: **7일(10080분).** 다른 Ranked Feed보다 훨씬 길다. 순위 변동은 "직전 수집"과 비교하는데(ADR-0009), 정보원이 주 1회만 바뀌므로 더 자주 받으면 같은 주끼리 비교되어 변동이 모두 사라진다.
  갱신 요일이 확실하지 않아 한 주를 건너뛰거나 같은 주를 두 번 받을 수 있다. 어긋나면 관리 화면에서 주기를 바꾼다.
- 새 Entry: 순위에 처음 오른 저장소. 주가 바뀐 뒤 첫 수집에서 일부가 NEW로 뜬다.
- 참고: 링크는 GitHub 저장소로 간다. 주간 증가 스타를 `metrics.starsGained`에 저장한다. 전체 스타·포크·언어는 응답에 없다.
  사이트가 보여 주는 지난주 대비 변동(▲▼·N)은 `metrics.rankChange`(오른 칸 수, 내려가면 음수)와 `metrics.isNewToTop`에 남기지만, 화면은 아직 이 값을 쓰지 않는다.
- 화면: 저장소 카드의 순위표. 그 주에 늘어난 스타와 직전 수집 대비 증감을 보여 준다.

**HelloGitHub** (`hellogithub`)
- 출처: [hellogithub.com](https://hellogithub.com)
- 가져오기: 공개 API `https://api.hellogithub.com/v1/?sort_by=featured&page=1`. 20개가 온다.
  `rank_by`와 `tid`를 붙이지 않은 기본 목록이고, 최신 월간호 앞쪽 20개와 같다.
- 새 Entry: 새로 추천된 저장소. 한 달에 한 번(매달 28일 전후) 묶음으로 올라오는 편이다.
- 참고: 제목과 요약은 영어판이 있으면 영어, 없으면 중국어다. 링크는 GitHub 저장소로 간다.
  조회 수(`clicks`)와 댓글 수(`commentCount`)를 `metrics`에 저장한다. 이 수치는 이 Feed를 바꾼 뒤에 처음 저장된 Entry부터 있다.

**HelloGitHub 순위** (Feed Group, Ranked Feed 8개)
- Feed: 기간(`monthly`·`yearly`) × 언어(전체·Python·JavaScript·Rust).
  id는 `hellogithub-<기간>`(전체 언어)과 `hellogithub-<기간>-<언어 소문자>`다(`hellogithub-yearly`, `hellogithub-monthly-python`).
- 가져오기: 같은 공개 API에 `rank_by=monthly|yearly&tid=<태그 ID>`를 붙인다. 페이지당 20개씩 2페이지(40개)까지 받고, 다음 페이지가 없으면 멈춘다.
  `tid`는 HelloGitHub 태그 ID다: 전체 `all`, Python `Z8PipJsHCX`, JavaScript `x3YH09wlKN`, Rust `D4JBAUo967`.
  `lang`·`rank_by=weekly`처럼 모르는 파라미터는 오류 없이 무시되니, 값을 바꿀 때는 응답이 달라지는지 직접 확인한다.
- 순위: **HelloGitHub이 정한 순서**다. 조회 수 순이 아니고 정렬 기준은 알려져 있지 않다. 점수로 다시 정렬하지 않는다.
- 월간은 최신 월간호의 목록이라 한 달 동안 같다. 그래서 순위 변동은 거의 없고, 새 호가 나오는 매달 28일 전후에 NEW가 한꺼번에 뜬다.
  언어를 `tid`로 서버에서 거르므로 전체 목록 앞 20개에서 거르는 것보다 많다(Rust는 5개뿐이다).
- 지원하는 언어 태그는 Python, Java, C++, JavaScript, Rust, 그리고 Tutorial·AI·Algo·Game이다. TypeScript·Go는 없다.
- 주기: 월간 1일, 연간 3일. 목록이 천천히 바뀌어 길게 둔다.
- 화면: 저장소 카드의 순위표. 언어, HelloGitHub 조회 수, 댓글 수, HelloGitHub 링크를 보여 준다. 스타·포크는 응답에 없다.

### AI·LLM

**OpenAI News** (`openai-news`)
- 출처: [openai.com/news](https://openai.com/news)
- 가져오기: 공식 RSS `https://openai.com/news/rss.xml`
- 새 Entry: 새 글.
- 게시일 하한: `2026-01-01`. RSS에 2015년부터의 글 전체(1230건)가 들어 있어서, 그 이전 글은 저장하지 않는다.
  처음 받아 둔 이전 글은 마이그레이션 `0004`에서 지웠다(Bookmark했거나 연 글은 남김).

**Codex Reset** (`codex-reset`)

- [이벤트 목록](https://codexresets.net/api/v1/events)의 X 게시물 ID를 Dedup Key로 사용한다. 수집 시작일 하한은 없다. 공개 RSS도 같은 공지를 담지만 API가 분류와 목표 시각을 따로 제공한다. 미래 목표가 있으면 [현재 상태](https://codexresets.net/api/v1/status)와 대조한다.
- 2026-12-27 Mac과 운영 collector의 공용 HTTP 클라이언트로 확인했다. 목록과 RSS는 각각 HTTP 200으로 111건을 반환했다. 2025-09-17부터 영어 원문과 UTC 게시 시각이 있다. 로컬 DB에 두 번 적재해 신규 111건, 0건을 확인했다.
- [대표 글](https://x.com/thsottiaux/status/2136995950824673692)은 브라우저에서 열렸으나 두 환경 모두 공용 Reader에서는 HTTP 200 이후 본문을 얻지 못했다. API 요약과 원문 링크만 제공한다. 읽기와 자동 저장은 꺼 둔다.
- [알림 정책과 운영](guides/feed-notifications.md)에 따라 초기화 예고, 리마인더, 완료, 초기화권을 구분한다.

**OpenAI 개발자 블로그** (`openai-developer-blog`)
- 출처는 [한국어 개발자 블로그](https://developers.openai.com/ko-KR/blog)다. OpenAI News와 별도로 6시간마다 수집한다.
- [개발자 홈](https://developers.openai.com/ko-KR)에서 최신 글의 연도를 확인하고, 최신순 목록을 따라 월이 커지면 전년도에 게시된 글로 본다.
  홈과 목록의 최신 글 날짜를 대조할 수 없거나 잘못된 날짜가 있으면 수집에 실패한다.
- 2026-12-01(UTC)부터 게시된 글만 Entry로 등록한다. 같은 글은 URL의 slug로 구분한다.
  2026-12-24 로컬 첫 수집에서 목록 43건 중 3건을 등록했다. 이전 글은 상세 요청을 보내지 않는다.
- Entry는 HTML 링크를 유지한다. 본문 미리 수집과 직접 읽기 모두 해당 URL 뒤에 `.md`를 붙여 공식 Markdown을 받는다.
  한국어판이 404일 때만 같은 slug의 영어 Markdown을 요청한다. 403·429·서버 오류는 기존 [본문 수집 정책](./adr/0023-prefetch-entry-content.md)을 따른다.

**Claude 변경 로그** (`claude-changelog`)
- 출처: [claude.com/ko/changelog](https://claude.com/ko/changelog?product=claude-code&product=claude-developer-platform)
- 가져오기: Claude Code와 Claude Platform으로 거른 한국어 목록 페이지에서 제목·게시일·요약을 읽는다. 첫 화면의 글만 온다(2026-12-14 확인 시 약 2주 치 20개).
  공식 RSS(`https://claude.com/changelog/rss.xml`)는 영어뿐이고 제품 필터가 먹지 않으며 요약이 없어 쓰지 않는다.
- 상세: 개별 글 페이지 아래에 "이전 업데이트" 목록(`<article data-post>`)과 태그 메타데이터(`<dl>`)가 함께 렌더링되므로, Reader가 해당 글의 리드·본문(`<article:not([data-post])>`)·관련 링크만 추출한다.
- 새 Entry: 새 글. 버전별 변경 전체가 아니라 알릴 만한 기능·정책만 골라 쓴 소개 글이다.

**claude.dev 블로그** (`claude-dev-blog`)
- 출처: [claude.dev](https://claude.dev/)
- 가져오기: 공식 RSS `https://claude.dev/rss.xml`. 2026-12-14 확인 시 2026년 4월 글부터 23개다.
- 새 Entry: 새 글. 한 달에 몇 건 정도이고 영어다.

**Claude Articles** (`claude-articles`)
- [기사 목록](https://claude.com/ko/resources/articles)에서 [공식 RSS](https://claude.com/resources/articles/rss.xml)에 실린 영어 기사를 수집한다.
  목록에서 바로 연결하는 claude.dev 블로그와 Anthropic 연구 글은 이 RSS에 포함되지 않는다.
- 게시일이 2026-12-01(UTC)인 글부터 새 Entry로 저장하고 원문 본문을 자동으로 수집한다.

**Higgsfield 블로그** (`higgsfield-blogs`)
- 출처: [higgsfield.ai/ko/community/blogs](https://higgsfield.ai/ko/community/blogs)
- 가져오기: 공식 RSS가 없어 커뮤니티 블로그 페이지 HTML 안의 TanStack Router 직렬화 데이터(`$_TSR.router`)에서 기본 정렬(인기 급상승) 50건을 읽는다.
- 새 Entry: 인기 급상승 목록에 처음 등장한 글. 첫 수집 때 현재 목록 50건이 들어오고, 이후에는 중복(`externalId`: 글 UUID)을 건너뛰어 새로 진입한 글만 쌓인다.
- 상세: 개별 글 HTML에는 본문이 직접 그려져 있지 않고 `contentUrl`(Lexical-Yjs `.bin`)이 실려 있다. 미리 수집하거나 원문을 새로 요청할 때 `.bin`을 받아 Markdown으로 복원한다. 읽기 화면은 저장된 Markdown의 영상도 `<video>` 플레이어로 보여 준다.

**Google DeepMind 블로그** (`google-deepmind-blog`)
- 출처: [deepmind.google/blog](https://deepmind.google/blog/)
- 가져오기: 공식 RSS `https://deepmind.google/blog/rss.xml`. 최신 100건(약 9개월 치)이 온다.
- 게시일 하한: `2026-11-01`. 첫 수집에서 오래된 글이 한꺼번에 쌓이지 않도록 최근 글부터 저장한다.
- 새 Entry: 새 글. 최근 글 일부는 RSS `<description>`이 비어 있어 목록 카드 요약이 비어 있을 수 있다.

**Google AI 블로그** (`google-ai-blog`)
- 출처: [blog.google/innovation-and-ai/technology/ai](https://blog.google/innovation-and-ai/technology/ai/)
- 가져오기: 공식 RSS `https://blog.google/innovation-and-ai/technology/ai/rss/`. 최신 20건이 온다.
- 새 Entry: 새 글. 대형 모델 발표는 Google DeepMind 블로그와 겹칠 수 있으며 Feed별로 Entry가 따로 생긴다(ADR-0002).

**Google 제품·플랫폼 블로그** (`google-products-blog`)
- 출처: [blog.google/products-and-platforms](https://blog.google/products-and-platforms/)
- 가져오기: 공식 RSS `https://blog.google/products-and-platforms/rss/`. Search·Chrome·Workspace·Android·Pixel·Fitbit 등의 최신 20건이 온다.
- 새 Entry: 새 글.

**Google Research 블로그** (`google-research-blog`)
- 출처: [research.google/blog](https://research.google/blog/)
- 가져오기: 공식 RSS `https://research.google/blog/rss/`. 최신 100건(약 1년 치)이 온다.
- 게시일 하한: `2026-11-01`.
- 새 Entry: 새 글. RSS `<description>`에 본문 요약 대신 연구 분야 이름만 들어 있다.

**Google Developers 블로그** (`google-developers-blog`)
- 출처: [developers.googleblog.com](https://developers.googleblog.com/)
- 가져오기: 공식 RSS `https://developers.googleblog.com/rss/`. 최신 20건이 온다.
- 새 Entry: 새 글. RSS 항목에 `pubDate`가 없어 `publishedAt`은 비어 있으며 수집 시점(First Seen) 순으로 정렬한다.

**Google Cloud 개발자 블로그** (`google-cloud-dev-blog`)
- 출처: [cloud.google.com/blog/topics/developers-practitioners](https://cloud.google.com/blog/topics/developers-practitioners/)
- 가져오기: 공식 RSS `https://cloudblog.withgoogle.com/topics/developers-practitioners/rss/`. 최신 20건이 온다. 전체 Cloud 블로그는 마케팅·행사 글이 많아 개발자·실무자 토픽 피드만 수집한다.
- 새 Entry: 새 글. RSS `<description>`에 본문 HTML이 들어 있어 앞 500자 평문이 요약에 저장된다.

**OpenRouter 새 모델** (`openrouter-models`)
- 출처: [openrouter.ai/models](https://openrouter.ai/models)
- 가져오기: 공개 API `https://openrouter.ai/api/v1/models`. 인증이 필요 없다. 등록된 모델 전체가 온다.
- 새 Entry: 새로 추가된 모델. 게시일은 모델이 OpenRouter에 추가된 날이다.
- 게시일 하한: `2026-01-01`. API가 매번 모델 전체를 주므로 그 이전에 추가된 모델은 저장하지 않는다. 새 모델이 없는 수집은 0건 성공이다.
  처음 받아 둔 이전 모델은 마이그레이션 `0004`에서 지웠다.
- 참고: 컨텍스트 길이와 토큰 가격은 `extra`에 저장한다. 원문 페이지가 가격표 대시보드라 화면에서 읽기 버튼을 비활성으로 둔다.

**Hugging Face 주간 인기 논문** (`hf-papers-weekly`)
- 출처: [huggingface.co/papers](https://huggingface.co/papers)
- 가져오기: 공개 API `https://huggingface.co/api/daily_papers?week=<지난주>&limit=30`. 지난 ISO 주(UTC)의 추천수 상위 30편이다.
- 새 Entry: 주가 바뀐 뒤 첫 수집 때 30편이 한꺼번에 들어온다. 그 주 동안은 0건이다.
- 화면: 추천수(▲)와 댓글 수를 보여 준다. 링크는 HF 논문 페이지로 가고, arXiv 주소는 `extra.arxivUrl`에 저장한다.

### 기업 기술 블로그

국내 10곳(`toss-tech`, `woowahan-tech`, `naver-d2`, `kakao-tech`, `daangn-tech`, `line-engineering`, `kakaopay-tech`, `aws-korea-tech`, `samsung-tech`, `musinsa-tech`)과 글로벌 4곳(`cloudflare-blog`, `meta-engineering`, `vercel-blog`, `stripe-blog`)을 개별 Standard Feed로 수집한다.
모두 공식 RSS·Atom(`rss` Handler)을 쓰며 주기 12시간, 게시일 하한 `2026-11-01`을 둔다.

- **본문 미리 수집 ON (8곳)**: 토스 테크(`toss.tech/rss.xml`), 라인(`engineering.linecorp.com/ko/feed/`), 카카오페이(`tech.kakaopay.com/rss.xml`), AWS 코리아(`aws.amazon.com/ko/blogs/tech/feed/`), Cloudflare(`blog.cloudflare.com/rss/`), Meta Engineering(`engineering.fb.com/feed/`), Vercel(`vercel.com/atom`), Stripe(`stripe.com/blog/feed.rss`). 자카르타 VPS와 `readOriginal` 원문 추출이 모두 정상 확인됐다(2026-12-18).
- **본문 미리 수집 OFF (6곳)**:
  - 당근(`medium.com/feed/daangn`)·무신사(`medium.com/feed/musinsa-tech`): 공식 Medium Publication RSS. 원문 페이지는 Cloudflare 403이라 자동 수집을 끈다. 요약은 RSS의 `<content:encoded>`에서 뽑는다.
  - 우아한형제들(`techblog.woowahan.com/feed/`): 원문 페이지가 Node `undici` 요청에 Cloudflare 403을 돌려줘 자동 수집을 끈다.
  - 삼성전자(`techblog.samsung.com/rss`): 자카르타 VPS에서 원문 520이 발생하고 HTML에 base64 이미지가 포함돼(편당 ~1.45MB) 자동 수집을 끈다.
  - 카카오(`tech.kakao.com/feed/`)·네이버 D2(`d2.naver.com/d2.atom`): 원문 페이지가 클라이언트 렌더링·RSC 구조라 `defuddle`로 본문이 온전히 뽑히지 않아 자동 수집을 끈다.
- **Vercel 블로그 (`vercel-blog`)**: `https://vercel.com/atom`은 Changelog와 `/blog/` 글이 섞여 오므로 `urlPrefix: 'https://vercel.com/blog/'`로 Changelog를 거른다.

### 채용 공고

신입 개발 공고를 모으는 Standard Feed다(원티드 직무군 6개, 점핏·사람인·링커리어 각 1개). 화면에서는 `job` 카드로 회사, 지역, 경력, 마감(`~10/30`, 마감일이 없으면 `상시`)과 기술스택·직무 태그를 보여 준다.
공고 링크는 지원 화면이 붙은 페이지라 읽기 버튼은 원티드(공고 데이터를 직접 읽음, ADR-0013)와 링커리어(상세 HTML에서 본문 추출)만 쓸 수 있고 점핏·사람인은 비활성으로 둔다. 네 Feed 모두 `extra`의 필드 이름이 같다(`location`, `career`, `deadline`, `alwaysOpen`, `tags`).
공식 API가 아니라 사이트가 자기 화면에서 부르는 주소를 쓰므로, 응답이 바뀌면 해당 Handler를 고친다. 같은 공고가 여러 사이트에 올라오면 Feed마다 Entry가 따로 생긴다(ADR-0002).

**원티드 신입** (Feed Group `wanted`, Standard Feed 6개)
- Feed: 직무군별 `wanted-backend`(백엔드), `wanted-web`(웹·프론트), `wanted-ai-data`(AI·데이터), `wanted-infra`(인프라·운영), `wanted-qa-manager`(QA·매니지먼트), `wanted-app`(앱).
  직무군에 든 직무는 `feed-definitions.ts`의 `wantedRoleGroups`에 있다(예: 백엔드는 서버 개발자·소프트웨어 엔지니어·자바·Node.js·파이썬·DBA).
- 출처: [wanted.co.kr](https://www.wanted.co.kr)
- 선언에 `scheduledExternally: true`가 있다. VPS가 주기대로 시도하지 않고 맥이 `next_run_at`을 바꿔 깨운다는 뜻이며, 관리 화면은 이 Feed의 주기 편집·일시정지를 제공하지 않는다(ADR-0017, 관리 API 필드 `AdminFeed.scheduledExternally`).
- **VPS IP는 원티드가 막아서 한국 IP의 프록시를 거친다**(맥에서 실행, ADR-0014, [원티드 데이터 가져오기](./sources/wanted.md)의 8장). 맥이 켜져 있을 때만 수집한다(맥이 VPS를 깨운다).
- 가져오기: 원티드 웹이 목록 화면에서 부르는 `https://www.wanted.co.kr/api/chaos/navigation/v1/results`에 `job_group_id=518`(개발), `job_ids`(직무 ID를 반복해서 붙임), `years=0`(신입 지원 가능), 최신 등록순.
  한 번에 30개씩, 다음 페이지가 없을 때까지 받는다(최대 34페이지·1020건). 상한에서도 다음 페이지가 있으면 실패로 알려 누락을 숨기지 않는다. 직무 하나가 아니라 여러 직무를 한꺼번에 묻는다.
- 새 Entry: 새로 등록된 공고. 경력 범위가 신입을 포함하는 공고(`신입~5년`, `경력 무관`)라 신입 전용은 아니다. **마감일은 수집에 쓰는 목록(chaos)에 없고 상세 페이지에만 있다(마감이 있는 공고는 일부).** 상세를 열면 마감일을 `extra.deadline`에 저장해 다음부터 카드에 `~10/31`로 보이고, 지나면 `마감`으로 보인다.
- 태그: 공고의 세부 직무(응답의 `category_tag`)와, 정규직이 아니면 `인턴`·`계약직`. 세부 직무는 공고가 가진 여러 직무 중 하나라서 Feed의 직무군과 다를 수 있다(예: 백엔드 Feed의 머신러닝 엔지니어).
- 겹침: 한 공고가 두 직무군에 걸리면 Feed마다 Entry가 따로 생긴다(ADR-0002). 전체 고유 공고는 340여 건이다(2026-09-30 확인).
- API 파라미터, 직군·직무 ID 표, 응답 필드 대응은 [원티드 데이터 가져오기](./sources/wanted.md)에 따로 정리했다.
- 상세: 읽기 버튼을 누르면 상세 페이지(`/wd/<id>`)의 `__NEXT_DATA__` 공고 데이터로 자격 요건, 주요 업무, 우대 사항, 채용 전형, 복지, 회사 소개를 보여 준다. 기업 자체 채용 사이트로 지원하는 공고는 `out_link`를 "기업 채용 사이트에서 지원" 링크로 붙인다.
  본문은 열 때마다 새로 가져오고, 가져온 본문은 `entry_content`에 저장한다(ADR-0019). 마감일은 Entry의 `extra`에도 저장한다(ADR-0013).
- 주기: 12시간. 공고는 천천히 올라오고 Handler가 매번 열린 공고 전체(직무군당 1~2페이지)를 받아서, 주기를 늘려도 놓치는 공고가 없다. 이전에 6시간으로 들어간 Feed는 마이그레이션 `0006`이 바꾼다.
- 참고: 공식 API가 아니어서 응답이 바뀌면 깨질 수 있다. 첫 수집에서는 직무군별로 수십~170건이 한꺼번에 들어온다.

**잡코리아 신입 · AI·개발·데이터** (`jobkorea-dev`)
- 출처: [jobkorea.co.kr](https://www.jobkorea.co.kr/Search/)
- 가져오기: 검색 결과 `/Search/?careerType=1&tabType=recruit&Ord=RegDtDesc&duty=...&Page_No=1` HTML의 Next.js App Router `__next_f` payload JSON에서 공고 목록을 파싱한다.
- 직무 필터: `AI·개발·데이터` (`10031`) 하위 26개 중 17개 포함(제외: `1000240` 게임개발자, `1000241` 하드웨어개발자, `1000243` 블록체인개발자, `1000246` IT컨설팅, `1000417` AI/ML연구원, `1000419` 데이터라벨러, `1000420` 프롬프트엔지니어, `1000421` AI보안전문가, `1000422` MLOps엔지니어). 전체 코드 번호는 `jobkorea-handler.ts` 주석에 정리했다.
- 홍보 글 제외: 제목이 `국비지원`·`국비교육`·`국비무료`·`훈련생 모집`에 해당하면 제외한다. 업종(`학원·어학원·교육원`)으로 자르면 에듀테크 기업의 실제 개발 공고가 빠지므로 제목만 본다.
- 새 Entry: 새 공고. `2070-01-01` 마감 표기는 상시 채용(`alwaysOpen`)으로 바꾼다. 상세 본문은 텍스트 HTML형·외부 사이트 연결형·이미지 전용형(추후 OCR 연동 대상)으로 나뉜다.

**점핏 백엔드 신입** (`jumpit-backend`)
- 출처: [jumpit.saramin.co.kr](https://jumpit.saramin.co.kr)
- 가져오기: `https://jumpit-api.saramin.co.kr/api/positions`에 `jobCategory=1`(서버/백엔드), `career=0`(신입), 최신 등록순, 첫 페이지.
- 새 Entry: 새 공고. 기술스택은 `extra.tags`, 마감일은 `extra.deadline`에 저장한다. 신입 공고가 적어서 한 번에 열 개 안팎이 온다.

**사람인 백엔드 신입** (`saramin-backend`)
- 출처: [saramin.co.kr](https://www.saramin.co.kr)
- 가져오기: 검색 결과 `/zf_user/search/recruit?searchword=백엔드&exp_cd=1&recruitSort=reg_dt`(30개)의 HTML을 파싱한다. `robots.txt`가 막지 않는 경로다.
- 새 Entry: 새 공고. 키워드 검색이 프론트엔드 공고까지 돌려주므로 직무 태그에 `백엔드/서버개발`이 있는 것만 남긴다(30개 중 25개 안팎).
- 참고: 마감 표기("~ 10/30(금)", "오늘마감", "상시채용")는 날짜나 상시로 바꾸고, 연도가 없어 한 달 넘게 지난 날짜는 다음 해로 본다. 경력은 "경력무관"이라고만 적힌 공고가 많다.

**링커리어 백엔드 신입** (`linkareer-backend`)
- 출처: [linkareer.com](https://linkareer.com/list/recruit)
- 가져오기: `https://api.linkareer.com/graphql`의 `activities` 질의(채용 `activityTypeID=5`, 진행 중, 직무 `103002` 백엔드/서버개발, 지원 자격 `NEW`, 최신순, 30개).
- 새 Entry: 새 공고. 직무 필터가 "모든 직무"로 표시한 공고도 돌려주므로 백엔드 직무를 직접 단 공고만 남긴다(30개 중 5개 안팎). 마감일이 없는 공고(상시·채용 시 마감)는 상시로 본다.

**수집하지 않는 곳**
- 로켓펀치: Cloudflare가 Node의 요청을 막는다(403). 같은 주소가 curl에서는 열려서 헤더 문제가 아니라 클라이언트 식별로 막는 것이다. 우회하지 않는다.
- 캐치·자소설닷컴: 캐치는 봇 확인 화면이 뜨고, 자소설닷컴은 목록을 브라우저가 나중에 채워서 HTML만으로는 공고가 없다.

### Y Combinator 스타트업

**Y Combinator 스타트업** (`yc-companies`)
- 출처: [ycombinator.com/companies](https://www.ycombinator.com/companies)
- 가져오기: 매일 갱신되는 공개 JSON API(`https://yc-oss.github.io/api/meta.json`)에서 `minYear: 2026` 이상 배치를 동적으로 선택해 배치 JSON을 읽는다. 이후 새 배치가 열려도 자동 포함된다.
- 상세: `https://www.ycombinator.com/companies/<slug>`의 `data-page` JSON에서 `one_liner`, `long_description`, 창업자, 외부 링크, 그리고 `launches[].body`(Launch YC 발표문 전문)를 Markdown으로 추출한다(`jobPostings` 제외).
- 주기: 하루 1회(`intervalMinutes: 1440`), 본문 자동 수집 기본 켜짐(`initialContentPrefetchFeeds`). `yc-oss/api`는 하루 1회 갱신되고 신규 배치 기업은 천천히 추가되므로, 기존 기업 변동은 거의 없다.

### 공모전

공모전 목록을 시간순으로 읽는 Standard Feed 6개다. 화면에서는 채용 공고와 같은 `job` 카드로 주최, 마감(`~12/18`, 지나면 `마감`), 분야 태그를 보여 준다.
여러 사이트에 올라온 공모전은 Feed마다 Entry가 따로 생긴다(ADR-0002). 요즘것들은 사이트에서 제공하는 분야 태그로 범위를 좁힌다.
목록에서 얻는 메타데이터를 저장하고, 요즘것들은 상세 API에서 접수 일정을 보완한다. 포스터는 분석하지 않는다.
마감이 지나도 이미 저장된 Entry는 남는다. 위비티·링커리어·요즘것들은 진행 중이거나 예정인 공모전만 가져온다. 다른 세 Feed는 최근에 끝난 대회도 포함한다.
위비티 기본 목록은 1~8페이지가 모두 접수중·접수예정·마감임박이고 마감된 공모전은 별도 목록(`mode=end`)에 있다(2026-11-19 확인). 링커리어는 `status: OPEN`으로 거른다.
첫 수집(2026-11-19 로컬 `--once`)은 위비티 45건(SPECIAL 14 + 일반 31), 링커리어 100건이었고 바로 다시 수집하면 둘 다 0건이었다. `dedup_key`는 모두 `ext:`다.
구조 변경 대비: 목록을 못 찾거나 응답 형태가 바뀌면 0건·예외라 Fetch Attempt 실패로 남는다. 목록은 그대로인데 주최·마감·분야 칸만 바뀌면 그 값이 조용히 비고 수집은 성공한다. 이 부분 열화는 받아들인다(카드에 마감이 안 보이면 Handler를 고친다).
수집 방식은 [ysl-bots/Contest](https://github.com/ysl-bots/Contest)의 대상·주소만 참고했다(라이선스가 없어 코드는 가져오지 않았다).

**위비티 공모전** (`wevity-contests`)
- 출처: [wevity.com](https://www.wevity.com/?c=find&s=1&gub=1)의 공모전 전체 분야 목록
- 가져오기: 목록 페이지 `/?c=find&s=1&gub=1&gp=<1~3>`의 HTML(`ul.list > li`)을 파싱한다. 공식 RSS·API가 없다. `robots.txt`는 모두 허용한다(`User-agent: * Allow: /`).
  페이지 사이에 2초를 쉰다. 한 번 수집에 요청 3번이다. 응답은 UTF-8이고 페이지에 `ul.list`는 공모전 목록 하나뿐이다.
- 순서: 1페이지 앞쪽은 SPECIAL 광고 상품 14개가 고정으로 붙고 그 뒤부터 등록순(공모전 번호 내림차순)이다. 페이지당 15개라 3페이지면 일반 공모전 31개다. SPECIAL도 공모전이라 함께 저장한다.
  SPECIAL은 등록일과 무관한 광고 자리라서, 광고가 바뀌면 몇 주 전에 등록된 공모전이 그날의 새 Entry로 들어온다(fixture의 ix=111899는 일반 목록 최신보다 575번 앞선다). 같은 번호가 이미 일반 목록에서 들어왔으면 중복되지 않는다.
- 수집량: 목록에 등록일이 없어 상세 페이지의 포스터 업로드 시각(`og:image` 파일 이름, 2026-11-19 확인)으로 쟀다. 일반 공모전 1번째가 11-19, 31번째가 11-17, 91번째가 11-14다.
  하루 15~20개 꼴이라 31개(3페이지)는 약 2일 치다. 하루 1회 수집이면 여유가 하루쯤뿐이라, collector가 하루 넘게 멈추면 그 사이 등록분 일부를 실패 기록 없이 놓친다.
  업로드 시각은 포스터를 다시 올리면 바뀌어 순서가 조금 어긋난다(예: 61번째가 11-18). 어림값으로만 쓴다.
- 새 Entry: 새로 등록된 공모전. 목록에 등록일이 없어 `publishedAt`은 비운다(정렬은 First Seen).
- 필드: 공모전 번호(`ix`)가 `externalId`, 주최사가 `author`, 분야가 `extra.tags`다. 목록의 `D-11`을 받은 날 기준 마감일(`extra.deadline`)로 바꾼다. 접수예정 공모전도 D-N은 마감까지의 날 수다
  (2026-11-19 상세 페이지 대조: 접수예정 ix=111899 `2027-02-22 ~ 2027-02-26`이 D-99, ix=112300 `2026-12-01 ~ 2027-01-30`이 D-72).
  조회수·SPECIAL 표시는 `raw`에만 남긴다. 상금은 상세 페이지에만 있어 저장하지 않는다.
- 참고: 이용약관은 얻은 정보의 상업적 이용(가공·판매)을 금지한다. 이 프로젝트는 개인용 리더라 링크와 메타데이터만 보관한다.
  원문 페이지가 정적 HTML이라 읽기 버튼은 그대로 둔다.

**링커리어 공모전** (`linkareer-contests`)
- 출처: [linkareer.com/list/contest](https://linkareer.com/list/contest)
- 가져오기: 채용 Feed와 같은 `https://api.linkareer.com/graphql`의 `activities` 질의(공모전 `activityTypeID=3`, 진행 중 `OPEN`, 최신순 `RECENT`, 100개). 요청 1번이다.
  `/list/contest` 화면의 `__NEXT_DATA__`(Apollo 캐시)도 같은 질의 결과라서(같은 순서·같은 id) HTML 대신 API를 쓴다.
  `activityTypeID`는 1 대외활동, 2 동아리, 3 공모전, 5 채용, 6 인턴이다(2026-11-19 확인).
- 새 Entry: 새로 등록된 공모전. 하루 10~30개가 올라와서(2026-11-13~19 확인) 100개면 며칠 수집이 밀려도 놓치지 않는다. 첫 수집에서는 100개가 한꺼번에 들어온다.
- 필드: 활동 id가 `externalId`, 주최 기관이 `author`, 등록 시각(`createdAt`)이 `publishedAt`, 분야(`categories`)가 `extra.tags`다.
  `recruitType`이 `NORMAL`이면 마감 시각을 한국 날짜로 `extra.deadline`에, `ASAP`(모집 시 마감)·`ALWAYS`(상시모집)면 `extra.alwaysOpen`에 넣는다(카드에 `상시`).
  ASAP·ALWAYS도 `recruitCloseAt`을 주지만 링커리어 화면은 그 날짜를 보이지 않고 "모집 시 마감"·"상시모집"으로 적는다. 2026-11-19 진행 중 451개 중 ASAP 7개, ALWAYS 2개였다. 채용 Feed와 같은 처리다.
  접수 시작일(`extra.startDate`)과 시상 규모(`extra.prize`, API는 만 원 단위 숫자를 준다. `"450"` → `450만 원`, 0이면 비움)도 저장하지만 화면은 아직 이 두 값을 쓰지 않는다.
- 참고: `linkareer.com/robots.txt`는 `/stem/learn/` 아래 일부만 막고 나머지는 허용한다. API 호스트 `api.linkareer.com`에는 `robots.txt`가 없다(404).
  이용약관은 자동 접속 프로그램으로 서버에 부하를 일으켜 서비스를 방해하는 행위를 금지한다. 하루 1회·요청 1번으로 둔다. 원문 상세 HTML에 본문이 있어 읽기 버튼을 쓸 수 있다. 끝에 신고 안내·관심 사용자 같은 화면 문구가 조금 붙는다.

**DACON 경진대회** (`dacon-competitions`)
- 출처: [dacon.io/competitions](https://dacon.io/competitions)
- 가져오기: DACON 웹이 쓰는 `https://app.dacon.io/api/v1/competition/list?offset=0`. 공식 API 문서는 없다. 요청 1번에 최신 대회 15개가 온다(`offset=1`이 다음 15개).
  `dacon.io` 화면은 브라우저가 아닌 요청에 AWS WAF 챌린지 페이지(202, 빈 본문 또는 `challenge.js`)를 줄 때가 있어 HTML은 쓰지 않는다. API 호스트는 JSON을 바로 준다(2026-11-20 확인).
- 새 Entry: 새로 열린 대회. 목록은 최근 대회가 앞에 온다. 대회는 한 달에 몇 개 수준이라(15개가 2026-06~11을 덮는다) 하루 1회·15개면 충분하다.
- 진행 중 필터가 없다: 응답의 `on_going`은 마감된 대회도 1이라 쓸 수 없다. 첫 수집에서는 최근 15개가 마감된 것까지 한꺼번에 들어오고 카드에 `마감`으로 보인다(2026-11-20에는 15개 모두 마감이었다).
  마감 지난 대회를 거르면 진행 중인 대회가 없는 기간에 0건이 되어 수집 실패로 기록되므로 거르지 않는다. 이후에는 새로 열린 대회만 들어온다.
- 필드: 대회 번호(`cpt_id`)가 `externalId`, 주최(`sponsor`)가 `author`(지금은 모두 비어 있다), 키워드(`keyword`, `|` 구분)가 `extra.tags`다.
  기간(`period_start`·`period_end`, 한국 시각 문자열)의 날짜를 `extra.startDate`·`extra.deadline`에, 총상금(`prize`, 만 원 단위)을 `extra.prize`에 넣는다. 상금이 0이면 비운다(화면 문구는 "본선 진출", "데이스쿨 프로 구독권" 등).
  등록 시각이 없어 `publishedAt`은 비운다. 목록과 상세에는 대회 기간(`2026.05.04 ~ 2026.06.01`)을 표시하고 정렬은 First Seen을 유지한다.
- 참고: `dacon.io/robots.txt`는 마이페이지 등 일부만 막는다. `app.dacon.io/robots.txt`는 없다(404). 이용약관은 확인하지 않았다.
  대회 페이지도 WAF 챌린지를 받을 수 있어 읽기 버튼을 비활성으로 둔다.

### 2026년 12월부터 수집하는 공모전

아래 세 Feed는 각각 하루 한 번 수집한다. `contestSince`를 `2026-12-01`로 선언했다. 한국 시각으로 이 날부터 등록된 공고를 포함한다. 등록일이 없는 두 정보원은 접수 시작일로 판단하고 목록에도 접수 기간을 표시한다. 두 날짜가 모두 없는 공고는 제외한다. 사이트별 목록에 없는 과거 공고는 따로 복원하지 않는다.

2026-12-23 자카르타 VPS의 운영 Collector와 같은 이미지·네트워크에서 새 Handler와 저장 계획을 실행했다. 세 사이트 모두 로그인·프록시 없이 목록을 받았고 각 한 건씩 원문 추출도 성공했다. 로컬 PostgreSQL에는 처음 23·3·11건, 두 번째에는 모두 0건이 추가됐다.

**Dev Event 해커톤·공모전** (`devevent-contests`)

- [해커톤·공모전](https://devevent.app/topics/hackathon) HTML의 `__NEXT_DATA__`에서 `props.pageProps.upcoming`과 `ended.data.events`를 읽는다. 요청 한 번에 현재 목록과 최근 종료 목록 첫 페이지가 온다. 종료 목록의 나머지는 순회하지 않는다.
- `id`로 상세 링크와 Dedup Key를 만든다. `create_date_time`은 한국 시각으로 해석해 `publishedAt`에 넣는다. `organizer`가 주최, `tags[].tag_name`이 태그다.
- `event_time_type=RECRUIT`이면 접수 시작·마감을 사용한다. `DATE`는 행사 일정으로만 표시한다. 행사 종료일을 접수 마감일로 달력에 올리지 않는다.

**AI Factory 경진대회** (`aifactory-contests`)

- [전체 경진대회](https://aifactory.space/ko/competition) HTML의 Next.js RSC 조각을 합친 뒤 `renewalHref`가 대회 경로인 카드의 `task`를 읽는다. 주최는 `page.name`, 상금은 `totalReward`, 대회별 ID는 `task.id`다. 같은 대회라도 트랙 ID가 다르면 별개다.
- UTC 시각을 한국 날짜로 바꾼다. 접수 기간은 `participationStartDate`와 `participationDeadline`, 대회 기간은 `startDate`와 `endDate`다. [9332번 대회](https://aifactory.space/ko/competitions/9332)의 접수 마감은 2027-01-07이고 대회 종료는 2027-02-22다.

**요즘것들 IT/AI/데이터 공모전** (`allforyoung-contests`)

- [IT/AI/데이터 분야](https://www.allforyoung.com/posts/contest?tags=28)에서 사용하는 `https://api.allforyoung.com/api/v2/feed/`에 `category=공모전`, `tags=28`, `order=latest`, `per_page=24`로 최신 두 페이지까지 요청한다. 광고와 마감된 항목을 제외하고 태그가 실제 붙은 일반 공고만 가져온다. 대상이 없는 날은 성공으로 처리한다.
- 공고 ID로 `/api/v2/posts/{id}/`를 0.5초 간격으로 순차 조회한다. 목록의 상대 날짜 대신 상세의 `start_date`와 `end_at`을 사용한다. 상시 공고는 `is_permanent`로 구분한다. 상세 응답의 본문과 첨부 파일을 목록 수집으로 저장하지 않는다.
- 상세 조회에서 삭제된 공고(404)나 잘못된 일정은 건너뛰고 공고 ID를 경고로 남긴다. 상세 조회 대상 전체가 실패하거나 목록 형식이 바뀌면 수집 실패로 기록한다. 일시적인 요청 장애는 공통 재시도 정책을 따른다.
- [이용약관 제12조](https://www.allforyoung.com/legal/terms)에 데이터베이스 복제·배포 관련 제한이 있다. 자동 수집에 대한 별도 승인은 확인되지 않았다.

## 수집을 종료한 Feed

- **TechCrunch** (`techcrunch`, 2026-11-17): 기술 산업 뉴스 Standard을 제외했다.
- **Product Hunt Standard** (`producthunt`, 2026-11-17): 안 읽음이 과도하게 쌓여 제외했다. 제품 발견은 기존 Product Hunt 주간·월간·연간 Ranked Feed로 이어간다.
- **Indie Hackers 주간 인기글** (`indiehackers-top-week`, 2026-12-22)은 목록에 요약이 없고 VPS와 Mac 모두 상세 페이지 요청에 403을 받아 제외했다.

선언에서 제외한 Feed는 배포 후 수집과 목록 표시가 중단된다. 기존 Entry·Bookmark·읽기 상태는 삭제하지 않는다.
