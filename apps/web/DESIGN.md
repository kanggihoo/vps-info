---
version: alpha
name: Trendboda
description: 여러 Feed를 읽는 개인용 서재. 먹색과 아이보리 두 테마, 살구색 강조, 픽셀 풍경과 선택형 빗소리를 사용한다. 읽을거리는 3열, 순위는 비교표, 모집은 달력으로 탐색한다.

fonts:
  sans: '"Geist Variable", "Pretendard Variable", system-ui, sans-serif'
  mono: '"Geist Mono Variable", ui-monospace, monospace'

colors:
  background: "#fffdf8"
  foreground: "#272521"
  card: "#faf7f0"
  card-foreground: "#272521"
  popover: "#fffefa"
  popover-foreground: "#272521"
  primary: "#9f421d"
  primary-foreground: "#ffffff"
  secondary: "#f3efe6"
  secondary-foreground: "#392215"
  muted: "#f3efe6"
  muted-foreground: "#635f58"
  subtle-foreground: "#706960"
  accent: "#eee8df"
  accent-foreground: "#251f1b"
  destructive: "#b03a3a"
  border: "#ded9cf"
  input: "#d4cfc6"
  ring: "#9f421d"
  brand: "#b84d22"
  brand-foreground: "#ffffff"
  brand-ink: "#9f421d"
  warn: "#c37d0d"
  warn-ink: "#865700"
  sidebar: "#f3efe6"
  sidebar-foreground: "#4d4943"
  sidebar-primary: "#272521"
  sidebar-primary-foreground: "#fffdf8"
  sidebar-accent: "#fce8d4"
  sidebar-accent-foreground: "#913916"
  sidebar-border: "#ddd7cc"
  sidebar-ring: "#9f421d"
  list: "#faf7f0"
  prose: "#38342e"
  sun: "#aa4b1d"
  byline: "#3b352e"
  lead: "#2c261f"
  source: "#625f59"
  headline: "#2d2925"
  selected-title: "#392215"
  selected-date: "#785135"
  selected-border: "#d9a881"
  faint: "#6c675f"
  nav-current: "#f5ddc7"

colors-dark:
  background: "#1c1b20"
  foreground: "#f2efee"
  card: "#222126"
  card-foreground: "#f2efee"
  popover: "#2a282e"
  popover-foreground: "#f2efee"
  primary: "#ffb78a"
  primary-foreground: "#1c1b20"
  secondary: "#28272c"
  secondary-foreground: "#f2efee"
  muted: "#28272c"
  muted-foreground: "#adaab1"
  subtle-foreground: "#99959e"
  accent: "#2d2c31"
  accent-foreground: "#fff6ef"
  destructive: "#e77979"
  border: "#302f35"
  input: "#45434b"
  ring: "#ffb78a"
  brand: "#ffb78a"
  brand-foreground: "#1c1b20"
  brand-ink: "#ffb78a"
  warn: "#e1a746"
  warn-ink: "#f1bc68"
  sidebar: "#131317"
  sidebar-foreground: "#c7c5cb"
  sidebar-primary: "#f2efee"
  sidebar-primary-foreground: "#131317"
  sidebar-accent: "#362b29"
  sidebar-accent-foreground: "#ffb78a"
  sidebar-border: "#29282d"
  sidebar-ring: "#ffb78a"
  list: "#18171c"
  prose: "#cfccd1"
  sun: "#ffb78a"
  byline: "#e3dfe1"
  lead: "#f0e8e2"
  source: "#bbb8c1"
  headline: "#eae8eb"
  selected-title: "#fff6ef"
  selected-date: "#c7ada2"
  selected-border: "#7c5c4b"
  faint: "#939099"
  nav-current: "#2b221e"

typography:
  wordmark:
    fontFamily: Geist
    fontSize: 21px
    fontWeight: 640
    lineHeight: 1.2
    letterSpacing: -0.055em
  app-title:
    fontFamily: Geist
    fontSize: 19px
    fontWeight: 670
    lineHeight: 1.25
    letterSpacing: -0.038em
  panel-title:
    fontFamily: Geist
    fontSize: 42px
    fontWeight: 730
    lineHeight: 1.28
    letterSpacing: -0.046em
  panel-mobile:
    fontFamily: Geist
    fontSize: 28px
    fontWeight: 730
    lineHeight: 1.28
    letterSpacing: -0.046em
  reading:
    fontFamily: Geist
    fontSize: 18px
    fontWeight: 400
    lineHeight: 1.85
    letterSpacing: -0.008em
  entry-title:
    fontFamily: Geist
    fontSize: 16.5px
    fontWeight: 590
    lineHeight: 1.45
    letterSpacing: -0.023em
  list-date:
    fontFamily: Geist
    fontSize: 12.5px
    fontWeight: 440
    lineHeight: 1.2
  body-sm:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 400
    lineHeight: 1.50
  body-sm-medium:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.50
  caption:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.40
  caption-bold:
    fontFamily: Geist
    fontSize: 13px
    fontWeight: 600
    lineHeight: 1.40
  micro-uppercase:
    fontFamily: Geist
    fontSize: 11px
    fontWeight: 600
    lineHeight: 1.40
    letterSpacing: 0.5px
  button-md:
    fontFamily: Geist
    fontSize: 14px
    fontWeight: 500
    lineHeight: 1.30
  numeric-sm:
    fontFamily: Geist Mono
    fontSize: 13px
    fontWeight: 400
    lineHeight: 1.40
  numeric-badge:
    fontFamily: Geist Mono
    fontSize: 12px
    fontWeight: 600
    lineHeight: 1.30

rounded:
  xs: 4px
  sm: 6px
  md: 8px
  lg: 12px
  full: 9999px

spacing:
  xxs: 4px
  xs: 8px
  sm: 12px
  md: 16px
  lg: 20px
  xl: 24px
  xxl: 32px
  xxxl: 40px

components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.button-md}"
    rounded: "{rounded.full}"
    padding: "10px 20px"
  button-secondary:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.button-md}"
    rounded: "{rounded.full}"
    padding: "10px 20px"
  button-ghost:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-foreground}"
    typography: "{typography.button-md}"
    rounded: "{rounded.md}"
    padding: "8px 12px"
  button-destructive:
    backgroundColor: "{colors.destructive}"
    textColor: "{colors.primary-foreground}"
    typography: "{typography.button-md}"
    rounded: "{rounded.full}"
    padding: "10px 20px"
  bookmark-toggle:
    backgroundColor: "{colors.card}"
    textColor: "{colors.subtle-foreground}"
    rounded: "{rounded.full}"
    size: 32px
  bookmark-toggle-active:
    backgroundColor: "{colors.card}"
    textColor: "{colors.brand-ink}"
  feed-nav-item:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.sm}"
    padding: "8px 12px"
  feed-nav-item-active:
    backgroundColor: "{colors.nav-current}"
    textColor: "{colors.sidebar-accent-foreground}"
    typography: "{typography.body-sm-medium}"
  feed-view-item:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sidebar-foreground}"
    typography: "{typography.micro-uppercase}"
    rounded: "{rounded.sm}"
    padding: "8px 0 6px"
  feed-view-item-active:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.sidebar-accent-foreground}"
    typography: "{typography.micro-uppercase}"
  sidebar-section-header:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.micro-uppercase}"
  badge-unread:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.brand-foreground}"
    typography: "{typography.numeric-badge}"
    rounded: "{rounded.full}"
    padding: "2px 8px"
  badge-failure:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.warn-ink}"
    typography: "{typography.numeric-badge}"
  library-symbol:
    backgroundColor: "{colors.sidebar}"
    textColor: "{colors.sun}"
  reader-body:
    backgroundColor: "{colors.background}"
    textColor: "{colors.prose}"
    typography: "{typography.reading}"
  calendar-day:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.foreground}"
    typography: "{typography.numeric-sm}"
    rounded: "{rounded.sm}"
  calendar-day-active:
    backgroundColor: "{colors.brand}"
    textColor: "{colors.brand-foreground}"
    typography: "{typography.numeric-sm}"
  story-date:
    backgroundColor: "{colors.list}"
    textColor: "{colors.faint}"
    typography: "{typography.list-date}"
  story-byline:
    backgroundColor: "{colors.background}"
    textColor: "{colors.byline}"
    typography: "{typography.body-sm-medium}"
  story-lead:
    backgroundColor: "{colors.background}"
    textColor: "{colors.lead}"
    typography: "{typography.reading}"
  story-source:
    backgroundColor: "{colors.list}"
    textColor: "{colors.source}"
    typography: "{typography.caption}"
  story-selected-date:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.selected-date}"
    typography: "{typography.list-date}"
  entry-row:
    backgroundColor: "{colors.list}"
    textColor: "{colors.headline}"
    typography: "{typography.entry-title}"
    padding: "17px 15px"
  entry-row-passed:
    backgroundColor: "{colors.list}"
    textColor: "{colors.foreground}"
    typography: "{typography.body-sm-medium}"
    padding: "17px 15px"
  entry-row-selected:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.selected-title}"
  entry-outline:
    backgroundColor: "{colors.selected-border}"
    height: 1px
  rank-row:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.body-sm-medium}"
    padding: "5px 20px"
  rank-board-card:
    backgroundColor: "{colors.card}"
    textColor: "{colors.card-foreground}"
    typography: "{typography.entry-title}"
    rounded: "{rounded.lg}"
  entry-panel:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.panel-title}"
    padding: "24px 32px"
  entry-meta:
    backgroundColor: "{colors.list}"
    textColor: "{colors.muted-foreground}"
    typography: "{typography.caption}"
  unread-divider:
    backgroundColor: "{colors.background}"
    textColor: "{colors.brand-ink}"
    typography: "{typography.caption-bold}"
  skeleton-block:
    backgroundColor: "{colors.muted}"
    rounded: "{rounded.xs}"
  inline-error:
    backgroundColor: "{colors.background}"
    textColor: "{colors.destructive}"
    typography: "{typography.caption}"
  tooltip:
    backgroundColor: "{colors.popover}"
    textColor: "{colors.popover-foreground}"
    typography: "{typography.caption}"
    rounded: "{rounded.md}"
    padding: "6px 10px"
---

# Design System: Trendboda

화면(`apps/web`)을 만들거나 고칠 때 따르는 디자인 기준이다. Google Stitch로 새 화면을 생성할 때도 이 문서를 그대로 넣는다.

## Overview

여러 Feed를 빠르게 훑고 한 편에 오래 머물 수 있는 서재다. 로고와 글 제목을 먼저 읽고 날짜와 안 읽음 수를 보조 정보로 쓴다. Entry를 열면 읽음 기록이 남으므로 첫 화면에서는 원문을 자동으로 열지 않는다. 빈 상세에도 픽셀 풍경을 두어 읽기 공간을 구분한다.

## Colors

- 기본은 다크다. 기존 사용자가 고른 라이트나 다크는 유지한다. 화면이 그려지기 전에 저장된 테마를 적용한다.
- 왼쪽부터 `sidebar`, `list`, `background`를 쓴다. 다크는 먹색, 라이트는 아이보리다. 본문은 `prose`, 제목은 `foreground`, 출처와 시각은 `muted-foreground`를 쓴다.
- 살구색과 구운 오렌지색을 테마별로 대응시킨다. `brand` 위에는 `brand-foreground`를, 일반 바탕에서 강조할 때는 `brand-ink`를 쓴다. 선택된 줄은 `sidebar-accent` 바탕과 테두리로 표시한다.
- 정보원 아이콘, 픽셀 풍경은 원래 색을 쓴다. [에셋 출처](ASSETS.md)를 참고한다. 오류는 `destructive`, 연속 실패 경고는 `warn-ink`다.
- [ADR-0007](../../docs/adr/0007-design-tokens-tailwind-shadcn.md)에 따라 YAML 변경 후 `npm run design:tokens`와 `npm run design:lint`를 실행한다. 생성된 CSS와 이름 목록은 직접 수정하지 않는다.

## Typography

UI는 Geist와 Pretendard, 숫자는 Geist Mono를 쓴다. 목록은 출처 13px/480, 제목 16.5px/590, 날짜 12.5px/440을 쓴다. 제목은 행간 1.45와 자간 −0.023em을 유지한다. 1120px 이하에서는 15px, 모바일에서는 17px이다.

상세 제목은 `clamp(30px, 2.6vw, 42px)`와 굵기 730, 행간 1.28, 자간 −0.046em을 쓴다. 위아래 여백은 18px과 25px로 둔다. 모바일은 제목 28px, 여백 16px과 21px이다. 순위와 모집은 수치와 일정이 함께 보이도록 `clamp(24px, 2vw, 32px)`로 줄인다.

본문은 18px, 모바일은 17px에 행간 1.85와 자간 −0.008em으로 시작한다. 첫 문단은 1.055배, 굵기 510, `lead` 색이다. 나머지는 400, `prose` 색을 쓰고 문단 간격은 1.25em으로 둔다. 읽기 설정에서 14~25px와 1.45~2.35 범위로 조절한다. 글을 옮겨도 같은 탭에서는 유지한다. 읽기 칼럼은 최대 720px이고 긴 주소와 코드가 칸을 밀어내지 않아야 한다.

## 서재의 그림과 소리

테마마다 네 가지 산과 호수 풍경을 둔다. Feed id로 같은 그림을 고른다. 장식은 원문 이미지와 구분하고 스크린 리더에서 제외한다. 픽셀을 흐리게 보간하지 않는다. 빗소리는 사용자가 눌렀을 때만 로컬 음원을 불러오며 탭을 숨기면 정지한다. 재생 중일 때 풍경 위에만 비를 표시한다. 동작 줄이기가 켜지면 움직임을 생략한다.

## 전체 글과 검색

`#/all`에서 모든 Feed의 최근 7일을 First Seen 기준으로 보여 준다. 검색어는 `q`에 두며 제목, 요약, 번역, 작성자와 Feed 이름을 대상으로 한다. 이전 7일을 더 불러오면 검색 범위도 함께 늘어난다.

## 모집 달력과 내 일정

`#/jobs`에서 여러 모집 Feed를 모은다. 달력 날짜 옆의 수는 한국 날짜 기준 마감 건수다. 날짜와 월로 좁히거나, 채용과 공모전을 구분한다. 상시·미정과 이미 마감한 공고도 따로 볼 수 있다. 내 일정에서는 브라우저에 저장한 개인 목표일을 기준으로 달력과 목록을 함께 바꾼다. 각 Feed의 기존 시간순 목록과 읽음 경계는 그대로 유지한다.

## Layout

사이드바와 펼친 Entry는 모든 Feed View가 함께 쓰고, 그 사이의 목록만 Feed View마다 다르다(ADR-0021). 높이는 `h-dvh`, 스크롤은 각 칸 안에서만 한다.

| 화면 | 데스크톱(`lg` 1024px 이상) |
|---|---|
| 읽을거리, 모집, Bookmark | 사이드바 `clamp(213px, 17vw, 265px)` + 읽을거리 목록 `clamp(314px, 26vw, 408px)` + 펼친 Entry `1fr`. Entry를 고르지 않아도 3열이다 |
| 순위: 모아 보기, 비교표, 축 나란히 | 같은 사이드바 + 목록 `1fr`. 펼친 Entry 칸이 없다 |
| 순위에서 Entry를 골랐을 때 | 읽을거리와 같은 3열. 비교표는 334~415px 목록 모양으로 접힌다 |

- 1024~1120px에서 사이드바는 192px, 읽을거리 목록은 292px이다. 달력과 열린 순위의 목록은 `clamp(334px, 28vw, 415px)`를 쓴다.
- **접고 펼 때**: 비교표가 접히거나 펴져도 고른 줄은 화면의 같은 높이에 둔다. 열 너비를 애니메이션하지 않는다.
- **비교표의 폭은 화면이 아니라 목록 칸을 기준으로** 정한다(container query). 640px 이하면 좁은 목록 모양, 641~999px이면 전체 스타 열을 빼고 막대를 숫자 밑으로 내린다.
- **`md`~`lg`**: 사이드바 + 목록 2열. Entry를 고르면 펼친 Entry가 목록 칸을 덮고, 뒤로(`ArrowLeft`)나 브라우저 뒤로 가기로 돌아온다. 목록은 그 아래 그대로 있어 스크롤 위치를 잃지 않는다.
- **768px 미만**(`md:` 아래): 1열. 본문에서는 전환 줄을 접는다. 읽을거리 상세 폭이 540px 미만이면 본문 도구를 둘째 줄로 내린다. 목록에서는 위에 목록 버튼(`Menu`)과 전환 줄을 고정하고, Feed 목록은 목록 버튼을 누르면 그 아래를 덮으며 열린다. Feed를 고르면 닫힌다.
  페이지 자체의 가로 스크롤은 실패다. 축 선택 줄만 그 줄 안에서 가로로 스크롤할 수 있다. 탭 대상은 최소 44px.
- **간격**: Tailwind 4px 단위를 쓴다. Entry 줄은 5px 간격을 두고, 모아 보기의 카드 사이는 16px(`gap-4`)이다.
- 요소를 겹쳐 쌓지 않는다. 예외는 768px 미만에서 연 Feed 목록, 1024px 미만에서 목록을 덮는 펼친 Entry다.

## Elevation & Depth

- 기본은 평평하게, 1px `border`로 구분한다. 줄과 카드에 그림자를 주지 않는다.
- 그림자는 툴팁·메뉴·Dialog처럼 잠깐 뜨는 shadcn 컴포넌트에만 남긴다. 발광·그라디언트 금지.

## Shapes

- `rounded-xs` 4px(스켈레톤) / `rounded-sm` 6px(전환 줄 칸, Feed 행) / `rounded-md` 8px(ghost 버튼, 툴팁, 안내 줄) / `rounded-lg` 12px(모아 보기 카드) / `rounded-full`(버튼·배지).
- 같은 종류의 요소에 다른 모서리를 섞지 않는다.

## Components

- **화면 전환**: 데스크톱에서는 전체 글, 북마크와 `보기` 아래의 읽을거리·순위·모집을 분리한다. 각 화면의 Feed 목록은 그 아래에 둔다. 모바일은 목록 위에 네 가지 화면을 한 줄로 놓는다. Shift+1~4는 기존 읽을거리·순위·모집·북마크 순서를 유지한다.
- **사이드바 아래쪽**: 빗소리와 설정, 관리 아이콘을 한 줄에 둔다. 서재 설정에서 대화 엔진, 키보드 도움말과 화면 밝기를 조절한다. 수집 실패 수는 관리 아이콘 옆에 표시한다.
- **Feed 행**: 18px 로고와 이름, 오른쪽 끝에 안 읽음 수 또는 순위의 새것 점을 둔다. 행 높이는 38px, 안쪽 여백은 좌우 11px이다. 선택하면 `nav-current` 바탕과 `brand-ink` 글자를 쓴다. 드래그 손잡이는 마우스나 포커스를 올렸을 때 보인다.
- **Group 행** (`feed-nav-group`): Feed Group 한 줄(ADR-0010). Feed 행과 같은 모양이다. Standard Feed의 Group은 묶인 Feed의 안 읽음 합계 배지를, Ranked Feed의 Group은 새것 점을 오른쪽 끝에 둔다.
  묶인 Feed가 실패 중이면 가장 큰 연속 실패 수를 경고로 보이고, 툴팁에 실패한 Feed를 한 줄씩 적는다.
- **새것 점** (`rank-new-dot`): 8px 살구색 원(`bg-brand`), 스크린 리더용 글자 "새로 진입 있음". 마지막으로 본 뒤 NEW가 생긴 Ranked Feed에 찍고, 비교표를 열면 사라진다. 한 번도 열지 않은 순위표에는 찍지 않는다(ADR-0022).
- **Feed Group 탭 줄** (`feed-group-bar`): 읽을거리와 모집에서 Group에 든 Feed를 볼 때 본문 위에 붙는 줄. 아래쪽 1px `border`, 목록 칸의 폭을 다 쓴다.
  첫 번째 축(기간, 구역)은 알약 탭(`rounded-full px-3 py-1.5`)이고 선택은 `sidebar-accent` 바탕이다. 탭 글자 옆에 그 Feed의 안 읽음 배지.
  나머지 축은 오른쪽 끝의 알약 모양 기본 `<select>`(1px `input` 테두리)이고, 선택지 글자에 안 읽음 수를 붙인다. 모바일에서는 탭과 드롭다운이 줄을 바꿔 44px 높이가 된다.
- **안 읽음 배지** (`badge-unread`): 사이드바에서는 배경 없는 Mono 숫자, 다른 곳에서는 `brand` 알약과 `brand-foreground` 숫자를 쓴다. 0이면 그리지 않는다.
- **NEW 수 배지** (`badge-rank-new`): 순위의 축 선택 줄과 모아 보기 카드에 쓴다. 속이 빈 알약(1px `brand` 테두리) + `brand-ink` Mono 숫자. 아직 읽지 않은 글의 수가 아니라 순위표에 새로 들어온 수라서 안 읽음 배지(채운 알약)와 모양을 구분한다. 0이면 그리지 않는다.
- **연속 실패** (`badge-failure`): 바탕 없이 경고 아이콘(`text-warn`) + Mono 숫자(`text-warn-ink`). 툴팁으로 다음 시도 시각을 보여 준다.
- **목록 머리**: 64px 한 줄에 Feed 이름, 현재 불러온 글 수, 정렬 방향과 요약·모두 읽음 버튼을 놓는다. 읽을거리는 오래된 순으로 시작한다. 최신순으로 바꾸면 Feed의 마지막 페이지부터 표시한다. 최신순에서 스크롤만으로 Read Cursor를 옮기지 않는다.
- **목록 행**: 출처, 제목, 형식과 날짜를 11px 간격으로 쌓는다. 위아래 17px, 좌우 15px 여백과 반경 13px를 쓴다. 좁은 데스크톱은 14px과 12px로 줄인다. 제목은 최대 세 줄이다. 이미 지나간 글도 제목 크기를 유지한다. 안 읽은 글은 출처 오른쪽에 6px 점을 표시한다. 요약은 목록 머리에서 펼칠 수 있다. 하단에 J 다음 글, K 이전 글, B 북마크를 안내한다.
- **Bookmark 목록**: Feed View별로 묶고 묶음 머리에 아이콘, 이름, 개수를 둔다. 줄에 Feed 이름(`foreground`)을 함께 적는다. 순위와 변동은 보이지 않는다. Bookmark API가 주지 않는 값이다. 선언에서 빠진 Feed의 Entry는 읽을거리에 묶는다.
- **Entry 메타** (`entry-meta`): 제목 아래 한 줄. `text-caption`, 사이 간격 12px(`gap-x-3`), 숫자는 `font-mono`. 카드 종류(`src/feed/feed-presentation.ts`)마다 보이는 것이 다르다.
  - 글(`article`): 호스트 · 작성자 · 시각 · 점수(`ArrowUp`) · 댓글(`MessageSquare`)
  - 저장소(`repository`): 언어(`foreground`) · 전체 스타(`Star`) · 기간 동안 늘어난 스타(`TrendingUp`, `+4.2K`) · 포크(`GitFork`) · HelloGitHub 조회 수(`Eye`) · 댓글 수(`MessageSquare`) · 정보원 페이지 링크. 요약 아래에 태그 4개까지(`Tag` 아이콘 + 글자)
  - 모델(`model`): 시각 · 컨텍스트 길이 · 입력·출력 가격(1M 토큰당 달러, 0이면 "무료")
  - 논문(`paper`): 저자 · 시각 · 추천(`ArrowUp`) · 댓글 · arXiv 링크
  - 릴리스(`release`): 시각 · 작성자. 요약(변경 사항)을 4줄까지 보인다
  - 큰 수는 `44K`, `1M`처럼 줄인다. 순위에서는 메타 줄 대신 비교표의 열로 보인다.
- **모아 보기** (`rank-board`): 순위의 첫 화면. 정보원마다 카드 하나(`bg-card`, 1px `border`, `rounded-lg`, 최소 폭 320px)에 상위 5개를 보인다. 카드는 폭에 맞춰 1~3열 이상으로 흐른다.
  - 카드 머리: 이름(비교표로 가는 링크, `ChevronRight`), 첫 번째 축 선택 줄, 수집 시각, NEW 수 배지, 비교 기준(`2일 전과 비교`), 대표 수치 이름. 줄은 비교표의 좁은 모양과 같고 변동도 보인다.
  - Entry를 고르면 카드를 한 열로 쌓아 334~415px로 접고 오른쪽에 펼친 Entry를 연다.
  - 상위 5개를 본 것만으로는 비교표를 본 것으로 치지 않는다. 점은 그대로 남는다.
- **비교표** (`rank-table`): Ranked Feed 하나의 화면. 목록 머리 아래에 열 이름 줄을 고정하고 순위순으로 한 줄씩 놓는다. 줄 높이 최소 52px, 넓을 때는 줄 사이 선이 없다.
  - 목록 머리 둘째 줄: `12. 12. 09:17 수집 · 2일 전에 본 순위와 비교`. 비교 기준은 `foreground`에 굵게. 처음 보는 순위표는 `처음 보는 순위표라 직전 수집(12. 12. 03:17)과 비교`. 변동을 보이는 화면에서 이 문구를 빼지 않는다(ADR-0022).
  - 열: 순위와 변동 · 제목과 설명 한 줄 · 언어 · 전체 스타 · 대표 수치와 막대 · 변화 · 댓글 · Bookmark. 값이 하나도 없는 열은 만들지 않는다. 숫자 열은 오른쪽으로 맞춘다.
  - 대표 수치는 저장소면 늘어난 스타(HelloGitHub는 조회), 나머지는 점수다. 막대는 그 순위표의 최댓값 대비 길이이고, 기준 이후 늘어난 만큼을 `foreground`로, 나머지를 흐린 `subtle-foreground`로 칠한다. 수치가 줄었거나 비교할 값이 없으면 전체를 흐리게 칠한다. 줄어든 양은 `변화` 열의 음수로만 보인다.
  - 열 이름(순위, 변동, 대표 수치, 변화, 댓글)을 누르면 그 값으로 정렬한다. 변동은 방향과 상관없이 많이 움직인 순서다. 정렬한 열은 `foreground`와 `ChevronDown`.
  - 필터: 목록 머리의 알약 `NEW` · `오름` · `내림` · `그대로` · `재진입` · `빠짐`과 개수. 0개면 그리지 않는다. 다시 누르면 풀린다. 빠진 Entry는 `빠짐`에서만 보이고, 순위 칸에는 기준에서의 순위를 적는다.
  - 빈 상태: "아직 순위표가 없습니다. 다음 수집은 14:30입니다."
- **순위 변동** (`rank-movement`): 순위 숫자 옆에 하나만 둔다. 좁은 목록에서는 숫자 아래로 내린다.
  - NEW는 강조색 알약(`bg-brand` + `text-brand-foreground`), 재진입은 1px `border` 알약 + `muted-foreground` 글자.
  - 오름·내림은 `ChevronUp` / `ChevronDown` + 계단 수. **10계단 이상**은 `foreground`에 굵게 쓰고 넓은 표에서는 아래에 `71위에서`(`micro-uppercase` 크기)를 적는다. 1~9계단은 `muted-foreground`에 보통 굵기.
    위가 비어서 함께 밀려 올라간 줄이 대부분이라(HN Best에서 유지된 77개 중 69개가 오름), 모두 같은 세기로 쓰면 크게 오른 것이 묻힌다.
  - 그대로면 아무것도 그리지 않고 스크린 리더용 글자만 둔다. 오름을 살구색으로, 내림을 빨강으로 칠하지 않는다.
  - NEW가 80%를 넘으면 줄마다 배지를 달지 않고 표 위 안내 줄에 `2일 전에 본 뒤 100개 중 99개가 새로 들어왔습니다.`라고 한 번 적는다. 이때는 빈 칸이 NEW로 읽히므로 그대로인 줄에 `그대로`라고 적는다.
  - 지난 순위와 지금 순위를 선으로 잇지 않는다.
- **축 선택 줄** (`rank-axis`): 순위에서 Group의 모든 축을 목록 머리 오른쪽에 알약 묶음으로 펼친다(기간, 언어, 구역). 고른 값은 `sidebar-accent` 바탕, 다른 값 옆에 NEW 수 배지. 맨 끝 묶음에서 `표`와 `기간 나란히` 같은 보기를 고른다.
- **축 나란히** (`rank-axis-columns`): 축 하나의 값마다 칸을 만들어 같은 비교표 줄을 나란히 놓는다. 한 항목에 마우스나 포커스를 올리면 다른 칸의 같은 항목도 `accent` 바탕이 된다. 칸 사이를 선으로 잇지 않는다. 칸 머리에 값 이름, 수집 시각, 비교 기준을 적는다. 640px 이하이거나 Entry를 펼쳤을 때는 고른 값 하나만 보인다.
- **Bookmark 토글** (`bookmark-toggle`): 32px 원형 탭 영역(모바일 44px). 꺼짐은 `subtle-foreground` 윤곽선, 켜짐은 `brand-ink`로 채운 북마크. 목록에서 꺼진 별은 줄에 마우스나 포커스가 있을 때만 보이고, hover가 없는 기기에서는 늘 보인다.
- **선택된 Entry 줄** (`entry-row-selected`): 펼친 Entry의 줄. `sidebar-accent` 바탕. 줄 전체가 눌리는 링크이고, Bookmark와 메타 줄 링크는 그 위에 올린다. 읽을거리, 순위, 모집이 같다.
- **펼친 Entry** (`entry-panel`): 위쪽 도구줄(아래 1px `border`) + `ScrollArea` 본문. 본문은 폭 84%, 작은 화면에서는 89%까지 넓힌다.
  - 읽을거리 상세는 이전·다음 글과 위치, 테마, Aa, 북마크, 원문 열기, 원문 읽기, 복사, 번역, 대화, 닫기를 고정 헤더에 배치한다. 상세 칸의 폭이 540px 미만이면 원문 열기부터 대화까지 둘째 줄에 둔다. 두 줄 모두 본문 스크롤과 분리한다. 상단의 얇은 선은 읽은 비율이다.
  - 순위와 모집은 기존처럼 원문 읽기, 복사, 번역, 대화를 본문 끝에 둔다. 어느 화면에서든 같은 단축키로 실행할 수 있다.
  - 풍경과 출처의 간격은 `clamp(28px, 4.2dvh, 52px)`이다. 로고, Feed 이름, 날짜, 읽기 시간 또는 요약 여부를 한 줄에 놓고 이어서 제목을 표시한다. 한국어는 분당 470자, 영어는 분당 220단어 기준으로 추정한다.
  - 저장된 본문이 있으면 외부 미디어를 제외하고 표시한다. 저장본이 없거나 조회에 실패하면 요약을 유지한다. 원문 읽기는 사용자가 직접 실행한다.
  - 수치 표: 순위, 대표 수치, 댓글 등을 줄로, `지금` · `지난번` · `변화`를 열로 둔다. 기준이 직전 수집이면 `지난번` 대신 `직전`이라고 적는다. 기준에 없던 Entry는 `지금`만 보인다.
  - 본문: 요약(`reading`) 또는 원문 본문. 원문을 가져오는 동안은 줄 모양 `Skeleton`, 실패하면 `Alert`(destructive)에 이유와 원문 링크.
  - 원문 본문 (`reader-body`): typography 플러그인 `prose prose-sm`. 색은 `index.css`에서 토큰으로 바꿔 쓴다. 이 칸에 한해 플러그인의 제목·목록 크기를 쓴다(토큰에 없는 글자 크기 금지의 예외). 링크는 `foreground` 밑줄.
  - 읽을거리·전체 글·모집 달력은 첫 대상의 미리보기를 표시한다. 미리보기만으로 Opened At을 기록하지 않는다. 표시할 항목이 없으면 목록에서 고르도록 안내한다.
- **Entry 대화** (`entry-conversation`): 펼친 Entry 본문 아래, 위쪽 1px `border`로 나눈 구역(ADR-0015). 머리에 "대화"(`entry-title`)와 오른쪽 끝 엔진·모델 이름(`caption` `muted-foreground`).
  - 질문은 `body-sm-medium` `foreground`, 답은 원문 본문과 같은 `prose prose-sm`이되 이미지와 HTML은 그리지 않는다. 답을 기다리는 동안은 줄 모양 `Skeleton` 세 줄.
  - 입력은 shadcn `Textarea`(`rounded-lg`). Enter로 보내고 Shift+Enter로 줄을 바꾼다. 첫 질문 전에만 보조 버튼 "요약", 주 버튼 "보내기"(둘 다 알약).
  - 실패는 `inline-error` 규칙 그대로: 이유 한 줄(`text-destructive`) + 보조 버튼 "다시 시도".
- **대화 엔진 드롭다운** (`llm-choice-select`): 서재 설정 안에 둔다. Feed Group의 언어 드롭다운과 같은 알약 모양 기본 `<select>`이고, 엔진마다 `optgroup`으로 묶는다. 인증 정보가 없는 엔진은 이름 옆에 "(인증 정보 없음)"을 붙이고 고를 수 없다.
- **읽음 경계와 목록 끝**: 새 글 시작 위치로 이동하고 스크린 리더에 경계를 알린다. 각 행에는 점으로 표시한다. 마지막 글을 읽음으로 바꿀 때는 `모두 읽음`을 사용한다.
- **버튼**: shadcn `Button`을 쓴다. 기본은 알약(`rounded-full`), 사이드바 안의 ghost 버튼만 `rounded-md`. 주 버튼 brand, 보조 버튼은 1px `border`만.
- **다크 모드 토글**: 본문 상단 또는 서재 설정의 ghost 아이콘 버튼(Lucide `Sun` / `Moon`). 기본은 다크, 선택은 `localStorage`에 남긴다. OS 설정(`prefers-color-scheme`)은 따르지 않는다.
- **포커스**: 모든 상호작용 요소에 `focus-visible:ring-2 ring-ring ring-offset-2`. 없애지 않는다.
- **아이콘**: 조작에는 `lucide-react`를 쓰고 Feed 로고는 로컬 파일을 쓴다. 선 굵기 1.5(`strokeWidth={1.5}`), 메타 14px, 버튼 18px. 유니코드 기호(★ ☆ ⚠ ▲ ↓)와 이모지는 쓰지 않는다.
- **로딩** (`skeleton-block`): shadcn `Skeleton`으로 Entry 줄 모양 그대로(제목 1줄 + 요약 2줄 + 메타 1줄) 5개. 비교표는 순위 칸과 제목, 수치 칸 모양으로 10줄. 스피너 금지.
- **빈 상태**: 다음에 무슨 일이 일어나는지 알려 준다. 예: "아직 수집된 Entry가 없습니다. 다음 수집은 14:30입니다." / "Entry의 별을 누르면 여기에 모입니다."
- **오류** (`inline-error`): 실패한 영역 안에 한 줄(`text-destructive`) + 다시 시도 버튼(보조 버튼). 콘솔에만 남기지 않는다.
- **툴팁** (`tooltip`): shadcn `Tooltip`. 연속 실패의 다음 시도 시각과 버튼의 동작·단축키를 표시한다. 키 표시는 shadcn/ui의 키 표시 컴포넌트를 쓴다. 아이콘은 `lucide-react`를 따른다.

### Feed 순서와 키보드 조작

- 읽을거리의 왼쪽 목록은 소식, AI · 연구, 국내 기술 블로그, 해외 기술 블로그 순서로 접고 펼친다. 구역명 옆은 Feed 수이고, 접었을 때 오른쪽에 보이는 숫자는 안 읽음 합계다. 브라우저에서 접은 상태를 기억하며 다른 Feed로 이동하면 해당 구역을 펼친다.

아래는 2026-10-02 인터뷰에서 합의한 화면 동작이다. 저장 경계는 [ADR-0016](../../docs/adr/0016-persist-feed-navigation-order.md), 키 조합과 탐색·상태 규칙은 [키보드 탐색 안내](../../docs/guides/keyboard-navigation.md)를 따른다.

- **Feed Navigation Order**: 768px 이상에서 Feed·Feed Group 줄의 작은 손잡이를 직접 드래그한다. 이름은 기존 선택 링크다. 읽을거리는 같은 구역 안에서만, 순위와 모집은 같은 Feed View 안에서만 정렬하며 이동 완료 시 자동 저장한다. `모아 보기`는 옮길 수 없다. 768px 미만에서는 손잡이를 숨기고 저장 순서만 따른다.
- **목록 탐색**: 패널 이동은 포커스만 옮긴다. 목록 방향키는 포커스를 옮기고 Enter로 연다. 정렬 손잡이의 이동 동작과 구분한다.
- **상세 유지**: 1024px 미만에서 목록 이동 단축키는 상세를 숨겨 목록을 표시하되 현재 Entry·원문 요청·상세 스크롤을 유지한다. 상세 이동 단축키로 다시 표시한다. 숨겨진 상세는 포커스와 스크린 리더 탐색에서 제외한다.
- **단축키 실행 표시**: 실행 가능한 도구 단축키를 누르면 해당 버튼에 기존 `accent` 배경을 짧게 표시한다. 복사 성공은 체크 아이콘과 `복사됨`을 약 1.5초 표시한다. 성공은 실제 작업 완료 후 표시하며 실패는 기존 inline-error 규칙을 따른다.
- **패널 포커스**: 선택 상태와 별개로 이동 대상에 포커스 링을 표시한다. 대화 입력·선택 상자·한글 조합 중에는 읽기 단축키를 실행하지 않는다.

### 관리자 패널

- 사이드바 아래쪽 `관리` 링크로 `#/admin`에 진입한다. 관리자 화면은 읽기 3열 대신 남은 폭을 사용한다(ADR-0017).
- 상단 카드에는 API 서버, 자동 수집, LLM 연결, DeepL 사용량을 구분한다. 다음 일정과 미확인 오류, 현재 실패·지연을 표 위에서 바로 확인한다.
- Feed 이름과 검색 결과의 종 버튼을 구분한다. 종 옆 숫자는 해당 Feed의 미확인 오류 수다. 수집 기록과 오류 탭에서는 실패 이유를 접지 않는다.
- 미확인 요약은 과거 글을 구분하고 404·410·451은 상태별로 묶는다. 오류 탭에 글 제목과 원문 링크를 표시한다. 추출에 실패한 원문이 있을 때 ‘본문 다시 수집’으로 해당 Feed의 추출 재시도를 예약한다.
- Feed 표에서 목록 수집 상태와 원문 저장 건수를 나누어 표시한다. 자동 수집과 원문 자동 저장은 shadcn Switch로 바꾼다. 행 끝의 관리 메뉴에서 상세 설정, 지금 수집, 완전 삭제를 제공한다. 삭제 전에는 Entry·원문·Bookmark 건수를 표시하고 취소에 먼저 포커스를 둔다.
- Feed를 선택하면 오른쪽 상세 패널에서 수집 기록·오류·설정을 전환한다. 이전·다음 Feed는 현재 필터를 따른다. 닫기·Esc·바깥 클릭 시 기존 행의 위치와 포커스를 유지한다. 모바일은 전체 너비를 쓴다.
- 상세 패널은 열 때 210ms, 닫을 때 150ms 동안 translateX로 움직이고 동작 줄이기를 선택한 경우 즉시 전환한다.
- 운영표와 이력은 shadcn `Table`을 쓴다. 좁은 화면의 가로 스크롤은 표 내부에 한정하고 페이지 전체는 가로로 넘치지 않는다.
- 선택 행은 `muted`, 정상 상태는 `foreground`, 실패는 `destructive`, 수집기 응답 없음은 `warn-ink`로 표시한다. 살구색을 상태 표시용으로 추가하지 않는다.
- 주기 입력은 shadcn `Input`, 조치 버튼은 shadcn `Button`으로 만든다. 버튼은 `rounded-full`, 그림자 없이, 글자는 `text-caption`이다. 모바일 조작 영역은 최소 44px이다.
- 갱신 실패는 마지막 데이터를 유지하되 해당 영역에 오류와 다시 시도를 표시한다. 응답 없음과 수집 실패를 구별하며, 기록이 없으면 그렇게 적는다.

### Motion

- 상태 전환(hover 바탕, 선택, Bookmark 켜짐)은 `transition-colors duration-150 ease-out`.
- 768px 미만의 Feed 목록이 열릴 때만 `opacity`, 200ms. 닫을 때는 고른 화면이 바로 보여야 하므로 움직이지 않는다.
- `motion-reduce:transition-none`으로 `prefers-reduced-motion`을 따른다.

### Copy & Terminology

- 화면 문구는 한국어. 도메인 용어는 [GLOSSARY.md](../../GLOSSARY.md) 표기를 그대로 쓴다 — Feed, Entry, Bookmark, Read Cursor. Feed View와 Rank Baseline은 문서와 코드에서만 쓰고, 화면에는 `읽을거리`·`순위`·`모집`과 `지난번`이라고 적는다.
  - _Avoid_: 소스, 채널, 게시물, 기사, 즐겨찾기, 저장함
- 짧고 사실만. 광고 문구 금지.
- 읽을거리의 날짜는 `2026년 12월 14일` 형식이다. 순위 비교 시각은 `12. 14. 14:30`과 `font-mono`를 쓴다.

## Do's and Don'ts

### Do

- 색·글자·모서리는 토큰 유틸리티(`bg-brand`, `text-entry-title`, `rounded-lg`)로만 쓴다.
- 강조색은 선택·새 글·Bookmark·마감과 순위의 수치에 쓴다.
- 숫자는 `font-mono tabular-nums`.
- 로딩은 모양 그대로의 스켈레톤, 빈 상태는 다음에 일어날 일을 알려 주는 문장.

### Don't

- 이모지, 아이콘 대용 유니코드 기호
- `Inter`, 세리프, 이탤릭
- 순수 검정 #000000, Tailwind 기본 팔레트, 임의 색 값
- `brand-foreground` 대신 임의의 글자색을 강조색 위에 쓰기
- 모든 행에 테두리와 그림자를 더하기. 선택한 행은 테두리와 배경으로 구분한다
- 목록과 본문 위에 떠 있는 버튼, 그림자, 발광, 그라디언트
- 스피너, "데이터 없음"으로 끝나는 빈 상태
- Entry 목록의 순차 등장(stagger) — 열자마자 새 글 구분선으로 스크롤하는 동작과 충돌한다
- 사용자가 켠 비 효과 외의 반복 장식 모션(pulse, float, typewriter), 커스텀 커서. 스켈레톤 shimmer만 예외
- `top` / `left` / `width` / `height` 애니메이션
- `100vh` / `h-screen`, 페이지 가로 스크롤
- Hero, CTA, "스크롤해 보세요" 류 문구
- 가짜 이름·숫자 — 예시는 실제 Feed(`hn-best`, `trendshift-weekly`)를 쓴다
