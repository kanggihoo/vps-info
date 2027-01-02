# Constraints

검토일: 2026-12-09. 소유자: @kanggihoo. 범위: Trendboda npm workspaces.

이 파일이 품질 기준의 원본이다. `package.json`의 `check:*`는 아래 명령을 묶는 실행 수단이다.
이번에는 기존 타입·lint·테스트에 변경 코드 Coverage, Gitleaks, Floor guard만 추가한다.

## Floor (항상 적용)

- Suppressions: 새 `@ts-ignore`, `@ts-nocheck`, `oxlint-disable`, `eslint-disable`, coverage·security 검사 무시 주석을 추가하지 않는다. 원인을 수정한다.
- Implementation: 미구현 stub과 오류를 숨기는 빈 catch를 남기지 않는다.
- Tests: 테스트 skip·삭제·assertion 제거는 이유를 명시하고 사용자 검토를 받는다. assertion 수가 줄었다고 guard가 잡으면 diff를 직접 검토하고, 줄어든 것이 맞으면 검토한 파일을 commit 메시지 trailer `Floor-Reviewed: <repo 상대 경로>`로 남긴다.
- Secrets: API 키·토큰·비밀번호를 소스에 넣지 않는다. 검사 결과는 비밀값을 가려서 보고한다.
- Quality bar: 실패하는 기능을 통과시키려고 이 문서·검사 설정·스크립트·예외 목록을 약화하지 않는다.
- A flaky test leaves the main suite at once: fix it or delete it. A rerun is not a fix.

검사: `node scripts/floor-guard.mjs --base origin/main`

기준과 HEAD의 merge base부터 현재 작업 트리까지 검사하며 staged·unstaged·untracked 파일을 포함한다.
종료 코드 0은 탐지 없음, 1은 검토할 변경 탐지, 2는 검사 실행 실패다. 1과 2 모두 자동 통과시키지 않는다.
판정 규칙(2026-12-09 변경, 이 변경은 품질 기준 변경이다):

- `assertion-removed`: 삭제 없이 남아 있는 테스트 파일마다 diff에서 삭제된 assertion 줄(`expect`·`assert`·`should`)과 추가된 assertion 줄을 센다. 삭제가 더 많을 때만 탐지한다. interface가 바뀌어 `expect` 줄을 고친 교체(한 줄 삭제, 한 줄 추가)는 탐지하지 않는다. 다른 파일에 추가된 assertion과는 상쇄하지 않는다.
- `test-deleted`: 삭제된 테스트 파일의 assertion 줄 수를, 같은 diff에서 새로 추가된 테스트 파일들의 assertion 줄 수와 합쳐 비교한다. 새 테스트 파일이 하나 이상 있고 그 합이 삭제된 쪽보다 적지 않으면 이동으로 보고 탐지하지 않는다. 모자라거나 새 테스트 파일이 없으면 삭제된 테스트 파일 모두를 탐지한다. 어느 파일이 줄었는지 가릴 수 없기 때문이다.
- 애매하면 탐지한다. 줄 수만 세므로 한 줄에 여러 assertion을 합치면 줄어든 것으로 본다.
- `silenced-checker`, `unfinished-work`, `test-made-easier`, CONSTRAINTS 규칙·threshold 검사는 위 변경과 무관하게 그대로다.

검토 기록: 탐지된 `assertion-removed`·`test-deleted`를 사람이 검토했다면 commit 메시지에 `Floor-Reviewed: <repo 상대 경로>`를 한 줄씩 적는다. guard는 기준과 HEAD의 merge base부터 HEAD까지의 commit 메시지와, `--message-file <path>`로 받은 작성 중인 메시지에서 이 trailer를 읽는다. 경로가 일치하는 파일의 위 두 규칙만 통과시키고, 다른 파일과 다른 규칙은 계속 탐지한다. 통과시킨 항목은 `[규칙] 경로 (reviewed)`로 출력해서 조용히 사라지지 않게 하고, 종료 코드에는 반영하지 않는다(미검토 탐지가 없으면 0).

한계(PR 리뷰가 맡는다):

- 개수 기반이라 `expect(x).toBe(2)`를 `expect(true).toBe(true)`로 바꾸는 것처럼 줄 수가 같은 내용 약화는 잡지 못한다. 이전에도 줄 변경만 보았지 내용은 판단하지 못했다. 내용은 리뷰가 확인한다.
- 같은 diff의 다른 새 테스트 파일이 assertion을 많이 가지고 있으면, 삭제된 테스트가 이동한 것처럼 보일 수 있다. 어떤 테스트가 어디로 갔는지는 가리지 않는다.
- trailer는 누구나 쓸 수 있다. 쓴 사람이 실제로 검토했는지 guard는 알 수 없으므로, PR 리뷰에서 `(reviewed)` 출력과 trailer 사용을 확인한다. trailer를 습관처럼 붙이는 것도 약화다.
- 테스트 파일은 경로 이름(`.test.`, `.spec.`, `_test.`, `test_`)으로, assertion은 줄 안의 단어로 판별한다. 다른 이름이나 다른 assertion 문법을 쓰는 테스트는 세지 않는다.
- git이 rename으로 보는 파일은 새 경로 하나의 변경으로 센다. 테스트 파일을 테스트가 아닌 이름으로 바꾸는 경우는 이전에도 보지 못했다.

`.constraintsignore`에는 검사 패턴 자체와 의도적 위반 예제를 담은 guard·guard 테스트만 기록한다.
다른 경로 추가는 품질 기준 변경으로 취급한다. Gitleaks가 secret 검사를 별도로 담당한다.

## Enforced with numbers

| Dimension | Rule | Checked by | Runs at | 이유 |
|---|---|---|---|---|
| Types | TypeScript 오류 = 0 | `npm run typecheck` | 코드 변경 후 묶음 검사, 작업 종료, CI | shared API 타입과 서버·화면 계약 유지 |
| Lint | Oxlint 경고·오류 = 0 | `npm run lint` | 코드 변경 후 묶음 검사, 작업 종료, CI | 기존 correctness·type-aware·React·접근성 규칙 유지 |
| Tests | 실패 = 0 | `npm test` | 관련 테스트 변경 시, 작업 종료, CI | 기존 동작 유지 |
| DB tests | 실패 = 0 | `npm run test:db` | DB·migration·DB API·scheduler·Feed 선언 변경 시, 로컬 Docker | 별도 `_test` DB에서 실제 PostgreSQL 제약·API·수집 동작 확인 |
| Changed-line coverage | 실행 가능한 변경 라인 Coverage ≥ 80% | `npm run test:coverage` 후 `node scripts/wf-artifacts/diff-coverage.mjs coverage/lcov.info --base origin/main --min 80` | 작업 종료, CI | 신규·변경 로직의 대부분을 실제 테스트로 실행 |
| Secrets | Gitleaks 미해결 탐지 = 0 | `npm run check:secrets` | 작업 종료, CI | 현재 소스와 Git 이력의 credential 유출 탐지 |
| Floor guard | 미검토 위반 = 0, 실행 실패 = 0 | `node scripts/floor-guard.mjs --base origin/main` | 작업 종료, CI | 검증 삭제·우회와 기준 완화 검토 |

### Coverage 범위와 baseline

- backend·web·llm의 Vitest V8 Coverage를 lcov로 수집한다. `coverage.include`로 테스트가 import하지 않은 application source도 포함한다.
- 테스트 자체, backend 테스트 지원 코드, CLI로 받은 shadcn/ui, 생성된 디자인 토큰은 제품 Coverage 대상에서 제외한다.
- `packages/api-types`는 타입 전용이다. 타입 검사가 담당하며 실행 Coverage를 만들지 않는다.
- Node로 직접 실행하는 저장소 관리용 `scripts/*.mjs`와 vendored wf 도구는 제품 Coverage 대상이 아니다. guard는 별도 `npm run test:guards`로 계약을 검사한다.
- `scripts/merge-coverage.mjs`는 workspace별 SF 경로만 repo 기준으로 정리한다. 검사 판정은 wf 원본 `scripts/wf-artifacts/diff-coverage.mjs`가 한다.
- unit suite의 lcov를 한 번 만들고 재사용한다. DB 코드의 실제 실행 Coverage가 필요하면 backend를 `RUN_DB_TESTS=1`로 같은 Coverage 명령으로 실행한다.
- 비교 기준: 로컬 기본 기준은 `origin/main`이다. CI(GitHub Actions)에서는 PR의 대상 브랜치(`origin/${{ github.base_ref }}`)를, main push에서는 `origin/main`을 `CHECK_BASE`로 전달한다. 단계별 PR은 실제 대상 브랜치와 비교하고, 없는 ref는 실패한다. wf에서는 spec 승인 commit을 `--base`로 넘긴다. 없는 ref나 lcov를 성공으로 취급하지 않는다.
- 최초 도입은 기존 기능 수정 PR과 분리한다. Feed·lint 수정 PR을 먼저 검증하고, 이 설정 PR은 그 브랜치를 대상으로 한다. 첫 PR 병합 후 이 PR의 대상을 main으로 바꾼다. 도입 전 변경을 새 기준으로 소급 평가하거나 해당 변경을 위해 threshold를 낮추지 않는다. 이 설정 PR은 application 실행 코드를 변경하지 않으므로 변경 Coverage의 실행 라인 분모는 0이며, 기존 전체 Coverage가 80%라는 뜻은 아니다.

## 실행 시점과 비용

- 로컬에서는 Node >=22.18, npm, Git, Gitleaks 8.30.1이 필요하다. macOS에서 scanner가 없으면 `brew install gitleaks`로 설치한다. Docker test 이미지에는 Git·Gitleaks를 포함한다.
- `npm run check:fast`: 타입·lint. 매 글자 수정마다 돌리지 않고 관련 변경을 묶어 실행한다.
- `npm run test:guards`: floor guard의 임시 Git 저장소 기반 회귀 검사와 Coverage 병합 검사.
- `npm run check:task`: fast → secret → floor → guard 회귀 검사 → 테스트+Coverage → 변경 Coverage.
- `npm run check:full`: task 검사 후 DB 통합 테스트. Docker가 실행 중이어야 한다.
- Git hook: `npm install`의 `prepare`가 `git config core.hooksPath .husky`를 설정해 `.husky/`의 hook을 켠다. husky 패키지는 쓰지 않는다. `commit-msg`는 Floor guard(약 1초)를 작성 중인 commit 메시지 파일과 함께 돌린다. `pre-commit`이 아니라 `commit-msg`인 이유는 `Floor-Reviewed` trailer가 있는 메시지를 guard가 읽어야 하기 때문이다. `pre-push`는 Floor guard(이때는 commit 메시지의 trailer를 읽는다), `check:fast`, `npm test`(합쳐서 약 25초)를 돌리고 `apps/backend`가 바뀐 push에서는 `test:db`도 돌린다. Docker가 꺼져 있으면 그 push는 실패한다.
  hook은 로컬 피드백이다. `--no-verify`로 건너뛸 수 있으므로 강제는 GitHub Actions의 `check:task` check와 `main` branch protection이 맡는다. Coverage와 Gitleaks는 시간과 환경 의존 때문에 hook에 넣지 않는다. hook은 Windows의 `cmd.exe`에서 `${CHECK_BASE:-origin/main}`이 확장되지 않는 문제를 피하려고 `check:floor` 대신 `node scripts/floor-guard.mjs`를 직접 호출한다.
  정당한 변경이 `Floor-Reviewed` trailer 없이 막히면 `--no-verify` 대신 trailer를 쓴다. 우회가 습관이 되면 진짜 약화도 같은 경로로 지나간다.
- 로컬 작업 종료 검사 예산은 90초를 목표로 한다. Docker 최초 pull·build와 CI는 이 예산에서 제외한다. 시간 초과를 검사 생략·성공으로 바꾸지 않는다.
- CI 실행: PR과 main 모두 GitHub Actions(`.github/workflows/ci.yml`)에서 `check:task`의 전체 검사를 병렬로 실행한다. `quality`는 배포 스크립트 테스트와 `npm run check:quality`를 실행한다. 두 Coverage job은 backend·reader와 web·content-worker·llm을 나눠 실행한다. 필수 check `check:task`는 모든 job의 성공을 확인하고 각 workspace의 lcov를 합쳐 변경 Coverage를 판정한다. checkout은 `fetch-depth: 0`이고 `.git`을 검사 컨테이너에 복사하므로, PR merge commit 기준 `git log`로 PR commit의 `Floor-Reviewed` trailer를 읽는다. PR에서는 `main` 병합의 필수 check이고, main에서는 통과해야 이미지 빌드와 배포로 넘어간다. 현재 CI에는 DB 서비스가 없으므로 DB 통합 테스트는 별도로 실행한다.

## Measured, not yet enforced

2026-11-18 단위 테스트 기준. 전체 Coverage는 과거 코드의 현황이며 이번에 전체 80%를 강제하지 않는다.

| Metric | Today | Direction | 측정 |
|---|---|---|---|
| backend line coverage | 42.94% (353/822) | 테스트 보강으로 올린다 | `npm run test:coverage -w @trendboda/backend` |
| web line coverage | 13.64% (134/982) | 사용자 흐름 테스트를 추가하며 올린다 | `npm run test:coverage -w @trendboda/web` |
| llm line coverage | 67.96% (70/103) | 테스트 보강으로 올린다 | `npm run test:coverage -w @trendboda/llm` |
| dependency vulnerabilities | critical 0, high 9, moderate 19, low 1 | high·critical 우선 분류·해소 후 차단 기준을 별도 승인한다 | `npm audit` |

Dependency 검사는 현재 현황 측정이다. 새 dependency를 추가·갱신하면 audit 결과도 검토한다. `audit fix --force`로 임의의 major upgrade를 하지 않는다.
성능, 전체 브라우저 접근성, mutation score, architecture 경계 수치는 이번에 도입하지 않는다.

## Exceptions

등록된 제품 코드 예외는 없다. 예외가 필요하면 규칙·정확한 경로·이유·소유자·만료일을 기록하고 사용자 승인을 받는다.
예외 유효기간은 최대 90일이다. 이전 도입 작업을 위한 변경도 기능 수정과 섞어 기준을 낮추지 않는다.
기준 변경은 기능 수정과 별도의 commit으로 남긴다. wf-implement 중 변경은 사용자가 판단할 deviation이다.
