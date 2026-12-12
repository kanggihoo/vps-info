---
version: alpha
name: Trendboda
description: 여러 Feed의 새 Entry를 매일 훑어보는 개인용 읽기 도구. Mintlify의 무채색 바탕과 민트 강조색을 가져오되 마케팅 요소는 버리고, Feed View(읽을거리·순위·모집)마다 목록 모양을 달리하고 펼친 Entry는 함께 쓰는 구조에 맞춰 촘촘하게 다듬었다. UI는 Geist(한글 Pretendard), 숫자는 Geist Mono. 기본은 라이트 모드이고 토글로 다크 모드를 켠다.

fonts:
  sans: '"Geist Variable", "Pretendard Variable", system-ui, sans-serif'
  mono: '"Geist Mono Variable", ui-monospace, monospace'

colors:
  background: "#ffffff"
  foreground: "#0a0a0a"
  card: "#ffffff"
  card-foreground: "#0a0a0a"
  popover: "#ffffff"
  popover-foreground: "#0a0a0a"
  primary: "#0a0a0a"
  primary-foreground: "#ffffff"
  secondary: "#f7f7f7"
  secondary-foreground: "#0a0a0a"
  muted: "#f7f7f7"
  muted-foreground: "#5a5a5c"
  subtle-foreground: "#888888"
  accent: "#f7f7f7"
  accent-foreground: "#0a0a0a"
  destructive: "#b03a3a"
  border: "#e5e5e5"
  input: "#e5e5e5"
  ring: "#007a5e"
  brand: "#00d4a4"
  brand-foreground: "#0a0a0a"
  brand-ink: "#007a5e"
  warn: "#c37d0d"
  warn-ink: "#95600a"
  sidebar: "#ffffff"
  sidebar-foreground: "#5a5a5c"
  sidebar-primary: "#0a0a0a"
  sidebar-primary-foreground: "#ffffff"
  sidebar-accent: "#ededed"
  sidebar-accent-foreground: "#0a0a0a"
  sidebar-border: "#e5e5e5"
  sidebar-ring: "#007a5e"

colors-dark:
  background: "#0a0a0a"
  foreground: "#fafafa"
  card: "#111112"
  card-foreground: "#fafafa"
  popover: "#111112"
  popover-foreground: "#fafafa"
  primary: "#fafafa"
  primary-foreground: "#0a0a0a"
  secondary: "#1c1c1e"
  secondary-foreground: "#fafafa"
  muted: "#1c1c1e"
  muted-foreground: "#a8a8aa"
  subtle-foreground: "#888888"
  accent: "#1c1c1e"
  accent-foreground: "#fafafa"
  destructive: "#e06b6b"
  border: "#2a2a2c"
  input: "#2a2a2c"
  ring: "#00d4a4"
  brand: "#00d4a4"
  brand-foreground: "#0a0a0a"
  brand-ink: "#00d4a4"
  warn: "#c37d0d"
  warn-ink: "#c37d0d"
  sidebar: "#0a0a0a"
  sidebar-foreground: "#a8a8aa"
  sidebar-primary: "#fafafa"
  sidebar-primary-foreground: "#0a0a0a"
  sidebar-accent: "#27272a"
  sidebar-accent-foreground: "#fafafa"
  sidebar-border: "#2a2a2c"
  sidebar-ring: "#00d4a4"

typography:
  app-title:
    fontFamily: Geist
    fontSize: 18px
    fontWeight: 600
    lineHeight: 1.40
    letterSpacing: -0.2px
  panel-title:
    fontFamily: Geist
    fontSize: 22px
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: -0.3px
  entry-title:
    fontFamily: Geist
    fontSize: 16px
    fontWeight: 600
    lineHeight: 1.40
    letterSpacing: -0.1px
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
    backgroundColor: "{colors.sidebar-accent}"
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
  entry-row:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.entry-title}"
    padding: "12px 16px 12px 20px"
  entry-row-passed:
    backgroundColor: "{colors.background}"
    textColor: "{colors.foreground}"
    typography: "{typography.body-sm-medium}"
    padding: "8px 16px 8px 20px"
  entry-row-selected:
    backgroundColor: "{colors.sidebar-accent}"
    textColor: "{colors.foreground}"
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
    backgroundColor: "{colors.card}"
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

> **2026-12-12: 구현 전인 화면이 들어 있다.** Feed View([ADR-0021](../../docs/adr/0021-feed-view-with-layout-per-reading-style.md))와
> Rank Baseline([ADR-0022](../../docs/adr/0022-compare-rank-with-last-viewed-snapshot.md))에 맞춰 Layout과 Components를 먼저 고쳤다.
> 코드는 아직 Stream·Ranked 두 구역과 Entry 카드 목록이다. 이 차이는 문서가 오래된 것이 아니므로 새 화면은 이 문서를 따른다. 구현이 끝나면 이 안내를 지운다.

## Overview

조용하고 밀도 있는 읽기 도구. 장식보다 **훑는 속도**와 **안 읽음 위치를 잃지 않는 것**이 우선이다.
하얀 캔버스와 무채색 회색 단계 위에서 민트 하나만 신호처럼 켜진다 — 안 읽음 수, "여기부터 새 글", 켜진 Bookmark. 마케팅 페이지가 아니므로 Hero, CTA, 일러스트 장식은 없다.

- **Density 6 — Daily App Balanced.** 읽을거리는 한 화면에 Entry 6–10개, 순위 비교표는 14–16줄이 보인다.
- **Variance 2 — Predictable Symmetric.** 사이드바와 펼친 Entry는 어디서나 같은 자리에 있다. Feed View마다 달라지는 것은 그 사이의 목록뿐이다.
- **Motion 3 — Static Restrained.** 움직임은 상태 변화를 알릴 때만 쓴다.

### 이 문서와 코드의 관계

- 위 YAML 토큰이 값의 단일 출처다. `npm run design:tokens`가 이 YAML을 읽어 `src/styles/design-tokens.css`와 `src/styles/design-token-names.ts`를 만든다. 그 파일은 손으로 고치지 않는다.
- 색 토큰 이름은 shadcn/ui의 CSS 변수 이름을 그대로 쓴다. 그래서 shadcn 컴포넌트가 고치지 않고도 이 팔레트로 그려진다. `colors.brand` → `--brand` → Tailwind `bg-brand`.
- `colors-dark`는 `.dark` 클래스(토글)에서 같은 변수에 덮어쓰는 값이다. 키는 `colors`와 1:1로 같아야 한다.
- `fonts`는 Tailwind `font-sans`, `font-mono`가 된다. `typography`의 각 항목은 `text-<이름>` 한 클래스로 크기·굵기·줄 간격·자간을 함께 준다(`text-entry-title`).
- `spacing`은 Tailwind 기본 4px 단위와 같아서 따로 생성하지 않는다: `xxs`=`1`, `xs`=`2`, `sm`=`3`, `md`=`4`, `lg`=`5`, `xl`=`6`, `xxl`=`8`, `xxxl`=`10`(`p-4` = 16px).
- `npm run design:lint`가 깨진 참조와 대비를 검사한다(`@google/design.md`).
- 기반: [Mintlify DESIGN.md](https://getdesign.md/mintlify/design-md)의 색·모서리·간격·버튼 체계. 마케팅 요소(hero 그라디언트, testimonial 오렌지, pricing, logo wall)와 Inter는 가져오지 않았다. Mintlify는 다크 팔레트를 공개하지 않아 `colors-dark`는 이 프로젝트에서 정했다.

## Colors

무채색 한 계열과 민트 하나로 만든다. 괄호 안은 Mintlify 원본 이름이다.

- **Background / Card** (`canvas` #ffffff · 다크 #0a0a0a / #111112) — 페이지 배경과 Entry 줄 / 모아 보기 카드 바탕
- **Muted / Secondary / Accent** (`surface` #f7f7f7 · 다크 #1c1c1e) — hover 바탕, 스켈레톤, 보조 버튼 바탕. shadcn에서 `accent`는 **hover 바탕**이지 브랜드색이 아니다
- **Sidebar Accent** (`hairline-soft` #ededed · 다크 #27272a) — 선택된 Feed View·Feed 행·Entry 줄
- **Border / Input** (`hairline` #e5e5e5 · 다크 #2a2a2c) — Entry 줄 사이 선, 카드 테두리, 사이드바 경계선
- **Foreground** (`ink` #0a0a0a · 다크 #fafafa) — Entry 제목, 선택된 Feed 이름
- **Muted Foreground** (`steel` #5a5a5c · 다크 #a8a8aa) — 메타데이터, 요약, 연 Entry 제목, 선택 안 된 Feed 이름
- **Subtle Foreground** (`stone` #888888) — 꺼진 아이콘 전용. 글자에는 쓰지 않는다(흰 바탕 대비 3.5:1)
- **Brand** (`brand-green` #00d4a4) — 유일한 강조색. **면과 선으로만** 쓴다: 안 읽음 배지 바탕, 새것 점, NEW 배지, 새 글 구분선. 그 위의 글자는 `brand-foreground`(검정)
- **Brand Ink** (#007a5e · 다크 #00d4a4) — 민트를 **글자·아이콘·포커스 링**에 쓸 때. 흰 바탕 대비 5.3:1. `ring`도 이 값이다
- **Warn** (`brand-warn` #c37d0d, 글자는 `warn-ink` #95600a) — 연속 실패 경고. 강조색이 아니라 상태색
- **Destructive** (`brand-error`를 대비에 맞춰 어둡게 한 #b03a3a · 다크 #e06b6b) — 요청 실패 안내

### 규칙

- 라이트 모드에서 `brand`를 글자색으로 쓰지 않는다(흰 바탕 대비 1.9:1). 대신 `brand-ink`. 민트 위에 흰 글자를 올리지 않는다.
- 선택 상태는 민트가 아니라 `sidebar-accent` 바탕 + `foreground` 글자로 표시한다. 민트는 "새것이 있다"는 신호 전용이다.
- Bookmark에 노랑, 배지에 빨강 같은 두 번째 강조색을 쓰지 않는다.
- Tailwind 기본 팔레트(`bg-zinc-100`, `text-emerald-600`)와 임의 값(`bg-[#123456]`)을 쓰지 않는다. 새 색이 필요하면 YAML에 이름을 붙여 추가하고 `npm run design:tokens`를 돌린다.
- 모든 글자는 WCAG AA(4.5:1), 아이콘과 포커스 링은 3:1 이상.
- `brand`의 채도는 100%로 stitch-design-taste의 채도 80% 미만 규칙을 넘는다. 넓은 면에 쓰지 않는 조건으로 Mintlify 값을 그대로 쓴다.

## Typography

- **UI:** `font-sans` — Geist에 한글이 없어 Pretendard가 받는다.
- **숫자:** `font-mono tabular-nums` — 날짜·시각, 안 읽음 수, 점수, 댓글 수, 연속 실패 횟수.
- 폰트 파일은 npm 패키지(`@fontsource-variable/geist`, `@fontsource-variable/geist-mono`, `pretendard`의 dynamic subset)로 받아 앱이 직접 서빙한다. 외부 CDN을 쓰지 않는다.
- **단계** (`text-<이름>`):
  - `app-title` 18/600 — 사이드바 앱 이름, 목록 머리의 제목, 비교표의 순위 숫자
  - `panel-title` 22/600 — 펼친 Entry의 제목
  - `entry-title` 16/600 — 읽을거리와 모집의 Entry 제목. 지나간 Entry와 순위 비교표의 제목은 `body-sm-medium`. 연 Entry는 크기를 유지하고 `muted-foreground`
  - `body-sm` 14/400/1.5 — Feed 이름, Entry 요약
  - `caption` 13 — 메타데이터, `caption-bold`는 구분선 라벨
  - `micro-uppercase` 11/600 — 전환 줄의 Feed View 이름, 사이드바 머리글, NEW 배지
  - `button-md` 14/500 — 버튼 라벨
  - `numeric-sm` 13, `numeric-badge` 12/600 — 숫자(`font-mono`와 함께)
- 위계는 크기보다 **굵기와 색**으로 만든다. 요약 줄 간격은 1.5 아래로 내리지 않는다.
- 펼친 Entry의 읽기 칼럼 최대 폭 760px, 요약은 2줄에서 자른다(`line-clamp-2`).
- **Banned:** `Inter`, 세리프, 이탤릭, 토큰에 없는 글자 크기(`text-[15px]`).

## Layout

사이드바와 펼친 Entry는 모든 Feed View가 함께 쓰고, 그 사이의 목록만 Feed View마다 다르다(ADR-0021). 높이는 `h-dvh`, 스크롤은 각 칸 안에서만 한다.

| 화면 | 데스크톱(`lg` 1024px 이상) |
|---|---|
| 읽을거리, 모집, Bookmark | 사이드바 240px + 목록 `minmax(340px, 440px)` + 펼친 Entry `1fr`. Entry를 고르지 않아도 3열이다 |
| 순위: 모아 보기, 비교표, 축 나란히 | 사이드바 240px + 목록 `1fr`. 펼친 Entry 칸이 없다 |
| 순위에서 Entry를 골랐을 때 | 읽을거리와 같은 3열. 비교표는 340~440px 목록 모양으로 접힌다 |

- **접고 펼 때**: 비교표가 접히거나 펴져도 고른 줄은 화면의 같은 높이에 둔다. 열 너비를 애니메이션하지 않는다.
- **비교표의 폭은 화면이 아니라 목록 칸을 기준으로** 정한다(container query). 640px 이하면 좁은 목록 모양, 641~999px이면 전체 스타 열을 빼고 막대를 숫자 밑으로 내린다.
- **`md`~`lg`**: 사이드바 + 목록 2열. Entry를 고르면 펼친 Entry가 목록 칸을 덮고, 뒤로(`ArrowLeft`)나 브라우저 뒤로 가기로 돌아온다. 목록은 그 아래 그대로 있어 스크롤 위치를 잃지 않는다.
- **768px 미만**(`md:` 아래): 1열. 화면 위에 목록 버튼(`Menu`)과 전환 줄을 고정하고, Feed 목록은 목록 버튼을 누르면 그 아래를 덮으며 열린다. Feed를 고르면 닫힌다.
  페이지 자체의 가로 스크롤은 실패다. 축 선택 줄만 그 줄 안에서 가로로 스크롤할 수 있다. 탭 대상은 최소 44px.
- **간격**: Tailwind 4px 단위를 쓴다. Entry 줄은 간격 없이 1px 선으로 나누고, 모아 보기의 카드 사이는 16px(`gap-4`)이다.
- 요소를 겹쳐 쌓지 않는다. 예외는 768px 미만에서 연 Feed 목록, 1024px 미만에서 목록을 덮는 펼친 Entry다.

## Elevation & Depth

- 기본은 평평하게, 1px `border`로 구분한다. 줄과 카드에 그림자를 주지 않는다.
- 그림자는 툴팁·메뉴·Dialog처럼 잠깐 뜨는 shadcn 컴포넌트에만 남긴다. 발광·그라디언트 금지.

## Shapes

- `rounded-xs` 4px(스켈레톤) / `rounded-sm` 6px(전환 줄 칸, Feed 행) / `rounded-md` 8px(ghost 버튼, 툴팁, 안내 줄) / `rounded-lg` 12px(모아 보기 카드) / `rounded-full`(버튼·배지).
- 같은 종류의 요소에 다른 모서리를 섞지 않는다.

## Components

- **전환 줄** (`feed-view-switcher`): 사이드바 맨 위, 앱 이름 아래 한 줄. 같은 너비 네 칸에 읽을거리(`Newspaper`) · 순위(`ListOrdered`) · 모집(`Briefcase`) · Bookmark(`Star`)를 둔다.
  칸은 위에서부터 18px 아이콘, 이름(`micro-uppercase`, 대문자로 바꾸지 않는다), 새것 표시다. 고른 칸은 `sidebar-accent` 바탕 + `foreground` 글자. 아래쪽 1px `sidebar-border`.
  - 새것 표시: 읽을거리와 모집은 안 읽음 합계 배지, 순위는 8px 민트 점, Bookmark는 배지 없이 개수(`muted-foreground`).
  - 다른 Feed View에 갔다가 돌아오면 보던 Feed, 스크롤 위치, 펼친 Entry로 돌아온다.
- **사이드바 목록** (`sidebar-section`): 고른 Feed View의 Feed만 Feed Navigation Order대로 보인다. 구역 머리글(`micro-uppercase` + `muted-foreground`)은 목록이 둘로 나뉠 때만 쓴다.
  - 순위: 맨 위에 `모아 보기`, 그 아래 머리글 "정보원"과 순위 Feed.
  - Bookmark: `전체`와 Feed View 이름 세 줄, 오른쪽에 개수.
- **사이드바 아래쪽**: 위쪽 1px `sidebar-border`로 나누고 대화 엔진 드롭다운, `관리` 링크, `키보드 ?`를 둔다. 실패 중인 Feed가 있으면 `관리` 줄 오른쪽에 경고 아이콘과 `N곳`(`badge-failure`)을 붙인다.
  다른 Feed View의 실패는 목록에 보이지 않기 때문이다.
- **Feed 행** (`feed-nav-item`): `rounded-sm`, `px-3 py-2`, 한 줄 말줄임. 선택되면 `sidebar-accent` 바탕 + `text-body-sm-medium`. 오른쪽 끝에 배지. Ranked Feed 행에는 수 대신 새것 점을 찍는다.
- **Group 행** (`feed-nav-group`): Feed Group 한 줄(ADR-0010). Feed 행과 같은 모양이다. Stream Feed의 Group은 묶인 Feed의 안 읽음 합계 배지를, Ranked Feed의 Group은 새것 점을 오른쪽 끝에 둔다.
  묶인 Feed가 실패 중이면 가장 큰 연속 실패 수를 경고로 보이고, 툴팁에 실패한 Feed를 한 줄씩 적는다.
- **새것 점** (`rank-new-dot`): 8px 민트 원(`bg-brand`), 스크린 리더용 글자 "새로 진입 있음". 마지막으로 본 뒤 NEW가 생긴 Ranked Feed에 찍고, 비교표를 열면 사라진다. 한 번도 열지 않은 순위표에는 찍지 않는다(ADR-0022).
- **Feed Group 탭 줄** (`feed-group-bar`): 읽을거리와 모집에서 Group에 든 Feed를 볼 때 본문 위에 붙는 줄. 아래쪽 1px `border`, 안쪽은 읽기 칼럼 폭.
  첫 번째 축(기간, 구역)은 알약 탭(`rounded-full px-3 py-1.5`)이고 선택은 `sidebar-accent` 바탕이다. 탭 글자 옆에 그 Feed의 안 읽음 배지.
  나머지 축은 오른쪽 끝의 알약 모양 기본 `<select>`(1px `input` 테두리)이고, 선택지 글자에 안 읽음 수를 붙인다. 모바일에서는 탭과 드롭다운이 줄을 바꿔 44px 높이가 된다.
- **안 읽음 배지** (`badge-unread`): 민트 알약 + 검정 Mono 숫자. 0이면 그리지 않는다.
- **NEW 수 배지** (`badge-rank-new`): 순위의 축 선택 줄과 모아 보기 카드에 쓴다. 속이 빈 알약(1px `brand` 테두리) + `brand-ink` Mono 숫자. 아직 읽지 않은 글의 수가 아니라 순위표에 새로 들어온 수라서 안 읽음 배지(채운 알약)와 모양을 구분한다. 0이면 그리지 않는다.
- **연속 실패** (`badge-failure`): 바탕 없이 경고 아이콘(`text-warn`) + Mono 숫자(`text-warn-ink`). 툴팁으로 다음 시도 시각을 보여 준다.
- **목록 머리** (`list-header`): 목록 칸 맨 위에 고정하고 아래쪽 1px `border`. 첫 줄은 제목(`app-title`)과 오른쪽 조작, 둘째 줄은 상태(`caption` `muted-foreground`).
  - 읽을거리와 모집: 상태는 `안 읽음 13개 · 다음 수집 10:17`. 조작은 지나간 글의 요약 펼치기(`AlignLeft` ghost 버튼)와 `모두 읽음`(보조 버튼). `모두 읽음`은 Read Cursor를 최신 Entry로 옮기고 목록 맨 아래를 보여 준다. 안 읽음이 없으면 그리지 않는다.
- **Entry 줄** (`entry-row`): 읽을거리, 모집, Bookmark의 목록. 카드로 감싸지 않고 칸 폭을 다 쓰며, 줄 사이는 1px `border`다. 제목 최대 3줄, 요약 2줄, 메타 한 줄.
  - 안 읽은 Entry는 왼쪽 여백에 7px 민트 점. hover는 `accent` 바탕.
  - **지나간 Entry** (`entry-row-passed`): 이번에 Feed를 열기 전에 Read Cursor가 지나간 Entry는 제목을 `body-sm-medium`으로 줄이고 요약을 감춘다. 읽는 동안 지나간 Entry는 줄이지 않는다. 높이가 바뀌면 읽던 자리가 흔들리기 때문이다.
  - 릴리스는 요약을 4줄까지 보이고, 지나간 뒤에도 1줄은 남긴다.
- **Bookmark 목록**: Feed View별로 묶고 묶음 머리에 아이콘, 이름, 개수를 둔다. 줄에 Feed 이름(`foreground`)을 함께 적는다. 순위와 변동은 보이지 않는다. Bookmark API가 주지 않는 값이다. 선언에서 빠진 Feed의 Entry는 읽을거리에 묶는다.
- **Entry 메타** (`entry-meta`): 제목 아래 한 줄. `text-caption`, 사이 간격 12px(`gap-x-3`), 숫자는 `font-mono`. 카드 종류(`src/feed-presentation.ts`)마다 보이는 것이 다르다.
  - 글(`article`): 호스트 · 작성자 · 시각 · 점수(`ArrowUp`) · 댓글(`MessageSquare`)
  - 저장소(`repository`): 언어(`foreground`) · 전체 스타(`Star`) · 기간 동안 늘어난 스타(`TrendingUp`, `+4.2K`) · 포크(`GitFork`) · HelloGitHub 조회 수(`Eye`) · 댓글 수(`MessageSquare`) · 정보원 페이지 링크. 요약 아래에 태그 4개까지(`Tag` 아이콘 + 글자)
  - 모델(`model`): 시각 · 컨텍스트 길이 · 입력·출력 가격(1M 토큰당 달러, 0이면 "무료")
  - 논문(`paper`): 저자 · 시각 · 추천(`ArrowUp`) · 댓글 · arXiv 링크
  - 릴리스(`release`): 시각 · 작성자. 요약(변경 사항)을 4줄까지 보인다
  - 큰 수는 `44K`, `1M`처럼 줄인다. 순위에서는 메타 줄 대신 비교표의 열로 보인다.
- **모아 보기** (`rank-board`): 순위의 첫 화면. 정보원마다 카드 하나(`bg-card`, 1px `border`, `rounded-lg`, 최소 폭 352px)에 상위 5개를 보인다. 카드는 폭에 맞춰 1~3열 이상으로 흐른다.
  - 카드 머리: 이름(비교표로 가는 링크, `ChevronRight`), 첫 번째 축 선택 줄, 수집 시각, NEW 수 배지, 비교 기준(`2일 전과 비교`), 대표 수치 이름. 줄은 비교표의 좁은 모양과 같고 변동도 보인다.
  - Entry를 고르면 카드를 한 열로 쌓아 340~440px로 접고 오른쪽에 펼친 Entry를 연다.
  - 상위 5개를 본 것만으로는 비교표를 본 것으로 치지 않는다. 점은 그대로 남는다.
- **비교표** (`rank-table`): Ranked Feed 하나의 화면. 목록 머리 아래에 열 이름 줄을 고정하고 순위순으로 한 줄씩 놓는다. 줄 높이 최소 52px, 넓을 때는 줄 사이 선이 없다.
  - 목록 머리 둘째 줄: `12. 12. 09:17 수집 · 2일 전에 본 순위와 비교`. 비교 기준은 `foreground`에 굵게. 처음 보는 순위표는 `처음 보는 순위표라 직전 수집(12. 12. 03:17)과 비교`. 변동을 보이는 화면에서 이 문구를 빼지 않는다(ADR-0022).
  - 열: 순위와 변동 · 제목과 설명 한 줄 · 언어 · 전체 스타 · 대표 수치와 막대 · 변화 · 댓글 · Bookmark. 값이 하나도 없는 열은 만들지 않는다. 숫자 열은 오른쪽으로 맞춘다.
  - 대표 수치는 저장소면 늘어난 스타(HelloGitHub는 조회), 나머지는 점수다. 막대는 그 순위표의 최댓값 대비 길이이고, 기준 이후 늘어난 만큼을 `foreground`로, 나머지를 흐린 `subtle-foreground`로 칠한다. 수치가 줄었거나 비교할 값이 없으면 전체를 흐리게 칠한다. 줄어든 양은 `변화` 열의 음수로만 보인다.
  - 열 이름(순위, 변동, 대표 수치, 변화, 댓글)을 누르면 그 값으로 정렬한다. 변동은 방향과 상관없이 많이 움직인 순서다. 정렬한 열은 `foreground`와 `ChevronDown`.
  - 필터: 목록 머리의 알약 `NEW` · `오름` · `내림` · `그대로` · `재진입` · `빠짐`과 개수. 0개면 그리지 않는다. 다시 누르면 풀린다. 빠진 Entry는 `빠짐`에서만 보이고, 순위 칸에는 기준에서의 순위를 적는다.
  - 빈 상태: "아직 순위표가 없습니다. 다음 수집은 14:30입니다."
- **순위 변동** (`rank-movement`): 순위 숫자 옆에 하나만 둔다. 좁은 목록에서는 숫자 아래로 내린다.
  - NEW는 민트 알약(`bg-brand` + 검정 글자), 재진입은 1px `border` 알약 + `muted-foreground` 글자.
  - 오름·내림은 `ChevronUp` / `ChevronDown` + 계단 수. **10계단 이상**은 `foreground`에 굵게 쓰고 넓은 표에서는 아래에 `71위에서`(`micro-uppercase` 크기)를 적는다. 1~9계단은 `muted-foreground`에 보통 굵기.
    위가 비어서 함께 밀려 올라간 줄이 대부분이라(HN Best에서 유지된 77개 중 69개가 오름), 모두 같은 세기로 쓰면 크게 오른 것이 묻힌다.
  - 그대로면 아무것도 그리지 않고 스크린 리더용 글자만 둔다. 오름을 민트로, 내림을 빨강으로 칠하지 않는다.
  - NEW가 80%를 넘으면 줄마다 배지를 달지 않고 표 위 안내 줄에 `2일 전에 본 뒤 100개 중 99개가 새로 들어왔습니다.`라고 한 번 적는다. 이때는 빈 칸이 NEW로 읽히므로 그대로인 줄에 `그대로`라고 적는다.
  - 지난 순위와 지금 순위를 선으로 잇지 않는다.
- **축 선택 줄** (`rank-axis`): 순위에서 Group의 모든 축을 목록 머리 오른쪽에 알약 묶음으로 펼친다(기간, 언어, 구역). 고른 값은 `sidebar-accent` 바탕, 다른 값 옆에 NEW 수 배지. 맨 끝 묶음에서 `표`와 `기간 나란히` 같은 보기를 고른다.
- **축 나란히** (`rank-axis-columns`): 축 하나의 값마다 칸을 만들어 같은 비교표 줄을 나란히 놓는다. 한 항목에 마우스나 포커스를 올리면 다른 칸의 같은 항목도 `accent` 바탕이 된다. 칸 사이를 선으로 잇지 않는다. 칸 머리에 값 이름, 수집 시각, 비교 기준을 적는다. 640px 이하이거나 Entry를 펼쳤을 때는 고른 값 하나만 보인다.
- **Bookmark 토글** (`bookmark-toggle`): 32px 원형 탭 영역(모바일 44px). 꺼짐은 `subtle-foreground` 외곽선 별, 켜짐은 `brand-ink` 채운 별. 목록에서 꺼진 별은 줄에 마우스나 포커스가 있을 때만 보이고, hover가 없는 기기에서는 늘 보인다.
- **선택된 Entry 줄** (`entry-row-selected`): 펼친 Entry의 줄. `sidebar-accent` 바탕. 선택을 민트로 칠하지 않는다. 줄 전체가 눌리는 링크이고, Bookmark와 메타 줄 링크는 그 위에 올린다. 읽을거리, 순위, 모집이 같다.
- **펼친 Entry** (`entry-panel`): 위쪽 도구줄(아래 1px `border`) + `ScrollArea` 본문. 본문은 읽기 칼럼 폭, `px-4 py-6`(데스크톱 `px-8`).
  - 도구줄: ghost 아이콘 버튼(`rounded-full`, 18px 아이콘) + `Tooltip`. 오른쪽 끝에 Bookmark(`Star`) · 원문 읽기(`BookOpenText`, 지원하지 않는 Feed에서는 숨기지 않고 흐리게 두어 6개 위치를 고정) · 복사(`Copy`) · 번역(`Languages`) · 대화(`Bot`) · 원문 열기(`ExternalLink`). 왼쪽 끝에 이전·다음 Entry(`ChevronUp`·`ChevronDown`)를 두고 순위에서는 `3 / 100`처럼 위치를 적는다(읽을거리와 모집은 목록을 나눠 불러와 전체 수를 모르므로 적지 않는다). 오른쪽 맨 끝에 닫기(`X`). 좁은 화면에서는 이전·다음 대신 뒤로(`ArrowLeft`). 켜진 상태는 `accent` 바탕, 켜진 Bookmark만 `brand-ink`.
  - 머리: Ranked Feed에서 열었으면 순위와 변동 표시 → 제목(`panel-title`) → 번역 중이면 원제목(`body-sm` `muted-foreground`) → 메타 줄(Feed 이름 `foreground` + Entry 메타) → Ranked Feed면 수치 표 → `Separator`.
  - 수치 표: 순위, 대표 수치, 댓글 등을 줄로, `지금` · `지난번` · `변화`를 열로 둔다. 기준이 직전 수집이면 `지난번` 대신 `직전`이라고 적는다. 기준에 없던 Entry는 `지금`만 보인다.
  - 본문: 요약(`body-sm`) 또는 원문 본문. 원문을 가져오는 동안은 줄 모양 `Skeleton`, 실패하면 `Alert`(destructive)에 이유와 원문 링크.
  - 원문 본문 (`reader-body`): typography 플러그인 `prose prose-sm`. 색은 `index.css`에서 토큰으로 바꿔 쓴다. 이 칸에 한해 플러그인의 제목·목록 크기를 쓴다(토큰에 없는 글자 크기 금지의 예외). 링크는 `foreground` 밑줄.
  - 아무것도 고르지 않았으면 "목록에서 Entry를 고르면 여기에 펼쳐집니다."
- **Entry 대화** (`entry-conversation`): 펼친 Entry 본문 아래, 위쪽 1px `border`로 나눈 구역(ADR-0015). 머리에 "대화"(`entry-title`)와 오른쪽 끝 엔진·모델 이름(`caption` `muted-foreground`).
  - 질문은 `body-sm-medium` `foreground`, 답은 원문 본문과 같은 `prose prose-sm`이되 이미지와 HTML은 그리지 않는다. 답을 기다리는 동안은 줄 모양 `Skeleton` 세 줄.
  - 입력은 shadcn `Textarea`(`rounded-lg`). Enter로 보내고 Shift+Enter로 줄을 바꾼다. 첫 질문 전에만 보조 버튼 "요약", 주 버튼 "보내기"(둘 다 알약).
  - 실패는 `inline-error` 규칙 그대로: 이유 한 줄(`text-destructive`) + 보조 버튼 "다시 시도".
- **대화 엔진 드롭다운** (`llm-choice-select`): 사이드바 아래쪽, `관리` 위. Feed Group의 언어 드롭다운과 같은 알약 모양 기본 `<select>`이고, 엔진마다 `optgroup`으로 묶는다. 인증 정보가 없는 엔진은 이름 옆에 "(인증 정보 없음)"을 붙이고 고를 수 없다.
- **새 글 구분선** (`unread-divider`): 가운데 `text-caption-bold` 라벨(`brand-ink`), 양쪽으로 1px `brand` 선. 화면에 하나.
- **목록 끝** (`timeline-end`): 마지막 Entry 아래에 "마지막 Entry입니다. 다음 수집은 14:30입니다."를 `text-caption` `muted-foreground`로 쓴다.
  Read Cursor는 Entry가 화면 위쪽 밖으로 나가야 움직이므로 마지막 화면의 Entry는 스크롤만으로 읽음이 되지 않는다. 화면 높이만큼 빈 공간을 두는 대신 목록 머리의 `모두 읽음`으로 옮긴다.
- **버튼**: shadcn `Button`을 쓴다. 기본은 알약(`rounded-full`), 사이드바 안의 ghost 버튼만 `rounded-md`. 주 버튼 검정, 보조 버튼은 1px `border`만.
- **다크 모드 토글**: 사이드바 앱 이름 오른쪽 ghost 아이콘 버튼(Lucide `Sun` / `Moon`). 기본은 라이트, 선택은 `localStorage`에 남긴다. OS 설정(`prefers-color-scheme`)은 따르지 않는다.
- **포커스**: 모든 상호작용 요소에 `focus-visible:ring-2 ring-ring ring-offset-2`. 없애지 않는다.
- **아이콘**: `lucide-react`만 쓴다. 선 굵기 1.5(`strokeWidth={1.5}`), 메타 14px, 버튼 18px. 유니코드 기호(★ ☆ ⚠ ▲ ↓)와 이모지는 쓰지 않는다.
- **로딩** (`skeleton-block`): shadcn `Skeleton`으로 Entry 줄 모양 그대로(제목 1줄 + 요약 2줄 + 메타 1줄) 5개. 비교표는 순위 칸과 제목, 수치 칸 모양으로 10줄. 스피너 금지.
- **빈 상태**: 다음에 무슨 일이 일어나는지 알려 준다. 예: "아직 수집된 Entry가 없습니다. 다음 수집은 14:30입니다." / "Entry의 별을 누르면 여기에 모입니다."
- **오류** (`inline-error`): 실패한 영역 안에 한 줄(`text-destructive`) + 다시 시도 버튼(보조 버튼). 콘솔에만 남기지 않는다.
- **툴팁** (`tooltip`): shadcn `Tooltip`. 연속 실패의 다음 시도 시각과 버튼의 동작·단축키를 표시한다. 키 표시는 shadcn/ui의 키 표시 컴포넌트를 쓴다. 아이콘은 `lucide-react`를 따른다.

### Feed 순서와 키보드 조작

아래는 2026-10-02 인터뷰에서 합의한 화면 동작이다. 저장 경계는 [ADR-0016](../../docs/adr/0016-persist-feed-navigation-order.md), 키 조합과 탐색·상태 규칙은 [키보드 탐색 안내](../../docs/guides/keyboard-navigation.md)를 따른다.

- **Feed Navigation Order**: 768px 이상에서 Feed·Feed Group 줄의 작은 손잡이를 직접 드래그한다. 이름은 기존 선택 링크다. 같은 Feed View 안에서만 정렬하며 이동 완료 시 자동 저장한다. `모아 보기`는 옮길 수 없다. 768px 미만에서는 손잡이를 숨기고 저장 순서만 따른다.
- **목록 탐색**: 패널 이동은 포커스만 옮긴다. 목록 방향키는 포커스를 옮기고 Enter로 연다. 정렬 손잡이의 이동 동작과 구분한다.
- **상세 유지**: 1024px 미만에서 목록 이동 단축키는 상세를 숨겨 목록을 표시하되 현재 Entry·원문 요청·상세 스크롤을 유지한다. 상세 이동 단축키로 다시 표시한다. 숨겨진 상세는 포커스와 스크린 리더 탐색에서 제외한다.
- **단축키 실행 표시**: 실행 가능한 도구 단축키를 누르면 해당 버튼에 기존 `accent` 배경을 짧게 표시한다. 복사 성공은 체크 아이콘과 `복사됨`을 약 1.5초 표시한다. 성공은 실제 작업 완료 후 표시하며 실패는 기존 inline-error 규칙을 따른다.
- **패널 포커스**: 선택 상태와 별개로 이동 대상에 포커스 링을 표시한다. 대화 입력·선택 상자·한글 조합 중에는 읽기 단축키를 실행하지 않는다.

### 관리자 패널

- 사이드바 아래쪽 `관리` 링크로 `#/admin`에 진입한다. 관리자 화면은 읽기 3열 대신 남은 폭을 사용한다(ADR-0017).
- 상단에는 수집기 응답·LLM 연결·DeepL 사용량을 카드로 두고, 아래에는 일반 Feed 운영표·원티드 예외 운영표·선택한 Feed의 수집 이력을 둔다.
- 운영표와 이력은 shadcn `Table`을 쓴다. 좁은 화면의 가로 스크롤은 표 내부에 한정하고 페이지 전체는 가로로 넘치지 않는다.
- 선택 행은 `muted`, 정상 상태는 `foreground`, 실패는 `destructive`, 수집기 응답 없음은 `warn-ink`로 표시한다. 민트를 상태 표시용으로 추가하지 않는다.
- 주기 입력은 shadcn `Input`, 조치 버튼은 shadcn `Button`으로 만든다. 버튼은 `rounded-full`, 그림자 없이, 글자는 `text-caption`이다. 모바일 조작 영역은 최소 44px이다.
- 갱신 실패는 마지막 데이터를 유지하되 해당 영역에 오류와 다시 시도를 표시한다. 응답 없음과 수집 실패를 구별하며, 기록이 없으면 그렇게 적는다.

### Motion

- 상태 전환(hover 바탕, 선택, Bookmark 켜짐)은 `transition-colors duration-150 ease-out`.
- 768px 미만의 Feed 목록이 열리고 닫힐 때만 `opacity`, 200ms `cubic-bezier(0.2, 0.8, 0.2, 1)`.
- `motion-reduce:transition-none`으로 `prefers-reduced-motion`을 따른다.

### Copy & Terminology

- 화면 문구는 한국어. 도메인 용어는 [GLOSSARY.md](../../GLOSSARY.md) 표기를 그대로 쓴다 — Feed, Entry, Bookmark, Read Cursor. Feed View와 Rank Baseline은 문서와 코드에서만 쓰고, 화면에는 `읽을거리`·`순위`·`모집`과 `지난번`이라고 적는다.
  - _Avoid_: 소스, 채널, 게시물, 기사, 즐겨찾기, 저장함
- 짧고 사실만. 광고 문구 금지.
- 날짜는 `Intl.DateTimeFormat('ko')`의 `9. 28. 14:30` 형식, `font-mono`.

## Do's and Don'ts

### Do

- 색·글자·모서리는 토큰 유틸리티(`bg-brand`, `text-entry-title`, `rounded-lg`)로만 쓴다.
- 민트는 안 읽음·새 글(순위표의 NEW 포함)·켜진 Bookmark에만 쓴다.
- 숫자는 `font-mono tabular-nums`.
- 로딩은 모양 그대로의 스켈레톤, 빈 상태는 다음에 일어날 일을 알려 주는 문장.

### Don't

- 이모지, 아이콘 대용 유니코드 기호
- `Inter`, 세리프, 이탤릭
- 순수 검정 #000000, Tailwind 기본 팔레트, 임의 색 값
- 두 번째 강조색, 흰 바탕 위의 `brand` 글자, 민트 위의 흰 글자, 선택 상태를 민트로 칠하기
- Entry 줄을 카드로 감싸기. 카드는 모아 보기와 관리자 패널에만 쓴다
- 목록과 본문 위에 떠 있는 버튼, 그림자, 발광, 그라디언트
- 스피너, "데이터 없음"으로 끝나는 빈 상태
- Entry 목록의 순차 등장(stagger) — 열자마자 새 글 구분선으로 스크롤하는 동작과 충돌한다
- 반복 장식 모션(pulse, float, typewriter), 커스텀 커서. 스켈레톤 shimmer만 예외
- `top` / `left` / `width` / `height` 애니메이션
- `100vh` / `h-screen`, 페이지 가로 스크롤
- Hero, CTA, "스크롤해 보세요" 류 문구
- 가짜 이름·숫자 — 예시는 실제 Feed(`hn-best`, `trendshift-weekly`)를 쓴다
