# ADR-0020: 이미지는 GitHub Actions에서 빌드해 GHCR에 올리고, VPS는 SSH로 받은 SHA를 pull해 배포한다

- 상태: 수용
- 결정일: 2026-11-20
- 수정일: 2027-01-02 (CI 검사 병렬화와 Coverage 병합)
- 관련: ADR-0001(결정 3을 대체), vps-infra ADR 0018·0019

## 배경

지금까지 `main` push는 VPS 안의 Jenkins(`vps-info` multibranch job)가 받아 Test → `.env` 복호화 → `docker compose up --build --wait` → ERD 순으로 배포했다.
ADR-0001 결정 3("이미지는 그 이미지가 실행될 대상 위에서 빌드한다")에 따라 이미지도 VPS에서 빌드했다.

- Jenkins는 VPS 메모리를 가장 많이 쓰는 프로세스다(vps-infra ADR 0006 실측: 2.0GB 중 1.0GB). Docker socket으로 도는 BuildKit 빌드는 Jenkins `mem_limit` 밖이라, 배포 중에는 그보다 더 쓴다.
- PR 검증은 이미 GitHub Actions로 옮겼다(vps-infra ADR 0018). CD만 Jenkins에 남아 실패 로그가 두 곳에 나뉘었다.
- VPS에는 이 저장소의 checkout이 없고 Jenkins workspace(named volume) 안에만 있어서, 운영에서 compose 명령을 직접 실행하기 어려웠다.

## 결정

1. **빌드 위치**: `main` 커밋의 이미지는 GitHub Actions(`.github/workflows/ci.yml`의 `image` job)가 `docker buildx bake -f compose.yml`로 빌드해
   `ghcr.io/kanggihoo/vps-info:<커밋 SHA>-<서비스>`로 push한다. 패키지는 하나이고 public이다. ADR-0001 결정 3을 대체한다.
2. **배포 경로**: `deploy`와 `deploy_retry`는 GitHub OIDC로 임시 Tailscale 기기를 등록한다. `tag:vps-info-deploy` 기기는 VPS의 Tailscale IPv4 TCP 2222에만 접근한다.
   `scripts/deploy-ssh/send.sh`가 기존 OpenSSH host key를 검증한다. SSH 명령은 전체 배포 시 `<sha> [erd]`, 부분 배포 시 `<sha> base=<마지막 배포 SHA>`다.
   VPS의 Tailscale SSH가 22번을 사용하므로, 사용자 systemd socket이 Tailscale 주소의 2222번에서 받아 `127.0.0.1:22`로 전달한다. VPS `authorized_keys`의 이 key는
   `command="/home/kkh/app/vps-info/scripts/deploy.sh",restrict`로 묶여 그 스크립트 말고는 실행할 수 없다.
3. **배포 내용**: `scripts/deploy.sh`가 main 이력만 허용하고 `~/app/vps-info` checkout을 맞춘다. SOPS 복호화 결과에 서비스별 태그를 더한 임시 환경 파일로 대상 서비스만 pull한 뒤 `up -d --no-build --wait`를 실행한다. 성공 후 `.env`를 교체한다. 마이그레이션이 바뀌었거나 `erd`를 받으면 ERD를 만든다.
4. **직렬화**: `deploy.sh`는 `/tmp/vps-deploy.lock`을 `flock`으로 잡는다. 다른 프로젝트의 배포 스크립트도 같은 lock을 쓴다.
5. **검사**: PR과 `main`은 품질 검사와 두 그룹의 Vitest를 별도 runner에서 실행한다. 품질 검사에는 배포 스크립트 테스트, 타입, lint, Gitleaks, Floor와 guard 회귀 검사가 포함된다.
   backend·reader와 web·content-worker·llm은 workspace별 lcov만 artifact로 전달한다. 필수 check `check:task`는 세 검사 모두 성공해야 보고서를 합치고 변경 Coverage를 판정한다.
   보고서가 없거나 비어 있으면 실패한다. `main`에서도 이 check를 통과해야 배포 대상을 정하고 `image`와 `deploy`로 넘어간다. 수동 재배포는 `workflow_dispatch`(main 선택, `erd` 옵션)로 한다.
6. **Jenkins 제거**: `Jenkinsfile`을 삭제한다. Jenkins 전용이던 vitest JUnit 출력 설정도 지운다.
7. **SSH 연결 재시도**: 각 runner는 `ConnectTimeout=15`, `ConnectionAttempts=1`로 한 번만 연결한다.
   첫 `deploy`에서 OpenSSH가 종료 코드 255와 TCP 연결 시간 초과를 보고하고 연결 성공 기록이 없을 때만
   `deploy_retry`가 새 GitHub-hosted runner에서 동일한 SHA와 기준 SHA 또는 ERD 옵션으로 한 번 더 시도한다.
   첫 job은 경고와 `retry=true`를 남기고 재시도 job이 최종 배포 결과를 결정한다. ntfy에는 최종 결과만 보낸다.
   SSH handshake, host key 검증, 인증, 원격 명령 실행 중의 실패와 원인 불명 오류는 재시도하지 않는다.
8. **알림**은 같은 저장소의 PR 검사 실패를 `vps-info-ci`로, main의 검사·빌드·배포 실패와 실제 배포 성공을 `vps-info-deploy`로 보낸다. 정상 생략, fork PR, 취소된 실행은 제외한다. 배포 알림에는 대상과 경과 시간을 표시한다. 실패는 우선순위 5로 보내고 알림 전송 실패는 배포 결과를 바꾸지 않는다.
9. **변경 범위**는 [배포 판정 스크립트](../../scripts/deploy-plan.sh)가 Actions API에서 찾은 마지막 main 배포 성공 SHA와 비교한다. 직전 push만 보면 대기 중 취소되거나 배포하지 못한 변경을 놓친다.
   정상적으로 배포를 생략한 실행은 거슬러 올라간다. 최근 이력에서 기준을 찾지 못하거나 실패·취소·이력 불일치가 있으면 전체를 배포한다. 수동 실행과 재실행도 전체 배포다.
   일반 문서, 테스트, 로컬 CLI 소스만 변경되면 필수 검사를 마치고 종료한다. 빌드 입력인 `apps/web/DESIGN.md`와 워크스페이스의 `package.json`은 제외 대상에 넣지 않는다.
10. **서비스 선택**은 Actions와 VPS가 같은 Git diff 규칙을 사용한다. 예를 들어 화면 변경은 app, Feed 선언 변경은 app과 collector, DB 변경은 migrate와 app과 collector를 함께 배포한다.
    의존 서비스가 추가되면 [경로 규칙](../../scripts/deploy-plan.sh)과 [판정 테스트](../../scripts/test-deploy-plan.sh)를 같이 바꾼다. 규칙 자체의 변경과 미분류 경로는 전체 배포한다.
    migrate가 대상이면 Compose의 마이그레이션 성공 조건을 유지한다. 그 외에는 `--no-deps`로 migrate 재실행을 막는다.
11. **부분 배포의 전제**는 VPS의 HEAD, 마지막 성공한 `.env`의 SHA, Actions가 보낸 기준 SHA가 일치하고 미완료 표시가 없는 것이다.
    서비스 조합 기록은 VPS의 `.git/vps-info-releases/<sha>`에 migrate, app, collector, llm 순서로 SHA만 남긴다. 도입 직전 전체 배포에는 공통 태그를 사용한다.
    기준이나 기록이 다르면 중단한다. 컨테이너 전환 도중 실패하면 일부만 바뀌었을 수 있으므로 `pending`을 남긴다. main 수동 전체 배포나 성공한 버전으로 복구해야 한다.

## 검토한 대안들

### VPS에서 계속 빌드하고 Actions는 SSH로 `up --build`만 실행

- 장점: GHCR이 필요 없고 ADR-0001 결정 3을 유지한다.
- 단점: 배포마다 VPS 2 코어가 빌드에 묶이고 BuildKit 메모리가 그대로 VPS에 실린다. Jenkins를 뺀 이득의 절반이 사라진다.
- 기각 사유: 메모리 절감이 이번 이전의 목적이다.

### VPS에 self-hosted runner를 둔다

- 장점: SSH key가 필요 없고 VPS 내부 네트워크에 바로 붙는다.
- 단점: runner 프로세스가 상주한다. 이 레포는 public이라 PR이 workflow를 고쳐 `runs-on: self-hosted`를 지정하면 docker socket 권한으로 코드가 돈다.
- 기각 사유: public 레포에서 호스트 권한을 가진 runner는 위험하다.

### 패키지를 private으로 두고 VPS가 GHCR에 로그인한다

- 장점: 이미지가 공개되지 않는다.
- 단점: VPS에 `read:packages` 권한의 classic PAT를 둬야 한다.
- 기각 사유: 소스가 이미 public이고 비밀값은 런타임 `.env`로만 들어가 이미지에 없다. 지킬 것이 없는데 secret만 늘어난다.

## 이유

ADR-0001이 결정 3을 택한 이유는 macOS(arm64)에서 amd64 이미지를 만들면 QEMU 에뮬레이션으로 느리다는 것이었다.
GitHub-hosted runner는 VPS와 같은 amd64라 이 비용이 없다. 배포는 이미지 pull과 재시작만 남아 VPS 부하가 작고,
PR·main 검사·빌드·배포 로그가 모두 Actions 한 곳에 모인다. VPS에서 이전 배포 SHA로 `deploy.sh`를 실행하면 기록된 서비스 조합을 다시 띄운다. DB 변경은 별도로 복구한다.

[2026-12-18 배포](https://github.com/kanggihoo/vps-info/actions/runs/50196302192)는 TCP 연결을 135초 기다리다 실패했고,
다른 runner에서 같은 SHA를 배포해 성공했다. [12월 22일 첫 시도](https://github.com/kanggihoo/vps-info/actions/runs/50978541385/attempts/1)에는 두 runner 모두 연결하지 못했다.
[같은 runner에서 두 경로를 비교](https://github.com/kanggihoo/vps-info/actions/runs/50986147070)했을 때 공인 IP는 7/10, Tailscale은 10/10에서 SSH 배너를 받았다. 공인 IP 연결이 실패한 3대는 모두 Tailscale 중계 경로를 사용했다. 이 검사는 로그인과 배포를 포함하지 않는다.

배포는 Tailscale 경로만 사용한다. 직접 연결이 어려울 때 Tailscale이 중계할 수 있다.
Tailscale SSH의 사용자 인증으로 배포하면 기존 `authorized_keys`의 강제 명령 제약을 잃는다. 그래서 기존 서버와 동일한 OpenSSH host key를 고정하고 Tailscale SSH 설정과 배포 키는 유지한다.
VPS의 OpenSSH에서는 프록시가 연결한 주소가 보인다. runner 출처는 GitHub Actions 실행과 Tailscale 기기 기록으로 대조한다.
원격 명령 전송 뒤에 연결이 끊기면 배포가 이미 시작됐을 수 있으므로 종료 코드 255만으로 다시 실행하지 않는다.

## 배포 경로 설정과 검증

1. 공용 socket은 [vps-infra](https://github.com/kanggihoo/vps-infra/tree/main/scripts/deploy-ssh)에서 관리한다. 최초 설치 시 VPS 배포 계정으로 `~/app/vps-infra/scripts/deploy-ssh/install.sh`를 실행한다. 사용자 systemd와 linger가 필요하다. `ss -lnt 'sport = :2222'`에서 Tailscale IPv4 한 주소만 수신하는지 확인한다. 기존 Tailscale SSH(22)와 공인 IP의 관리자 접속 설정은 유지한다.
2. Tailscale 정책에서 `tag:vps-info-deploy`를 관리자 소유로 정의한다. 태그에 VPS 한 대의 `tcp:2222`만 허용한다. 전체 허용 규칙에 태그가 포함되지 않도록 기존 기기 권한을 확인한다. 정책 테스트에 배포 포트 허용과 TCP 22·443 거부를 넣는다.
3. [Tailscale OIDC](https://tailscale.com/docs/integrations/github/github-action)의 issuer는 `https://token.actions.githubusercontent.com`이다. GitHub API `repos/kanggihoo/vps-info/actions/oidc/customization/sub`의 `sub_claim_prefix`에 `:ref:refs/heads/main`을 붙여 subject를 고정한다. `workflow_ref`는 `kanggihoo/vps-info/.github/workflows/ci.yml@refs/heads/main`으로 제한한다. `auth_keys` scope와 위 태그만 부여한다.
4. GitHub Actions Secrets에 `TS_CLIENT_ID`, `TS_AUDIENCE`, `TS_VPS_IPV4`를 넣는다. Tailscale 관리용 API 토큰은 저장하지 않는다. VPS IP를 바꾸면 socket 설정, 정책과 IP secret을 함께 갱신한다.
5. PR은 `scripts/deploy-ssh/test-send.sh`로 배포 인자와 재시도 조건을 검증한다. 운영 검증은 main의 CI에서 Tailscale 연결, SSH 인증, `[deploy] done <sha>`를 확인한다. 배포 연결을 되돌릴 때는 먼저 이전 workflow를 복원하고 vps-info 전용 OIDC와 태그, GitHub의 TS 설정을 정리한다. vps-infra도 `vps-info-ssh.socket`을 사용하므로 공용 socket은 계속 실행한다.

## 결과

- VPS에 `~/app/vps-info` checkout이 생긴다. 운영 compose 명령(`scripts/llm-login.sh` 등)을 그 디렉터리에서 실행한다.
- 운영 `.env`의 `IMAGE_TAG`는 릴리스 SHA다. 각 서비스는 `<서비스>_IMAGE_TAG`를 우선 사용하고 없을 때만 공통 태그를 사용한다.
- 로컬과 배포가 같은 Dockerfile·compose를 쓴다는 ADR-0001의 나머지 결정은 그대로다. 로컬은 `local-*` 태그로 계속 빌드한다.
- GitHub에 `VPS_DEPLOY_KEY` secret이 생긴다. 이 key로 할 수 있는 일은 main 이력의 커밋을 배포하는 것뿐이다.
- 이미지가 GHCR에 쌓인다. VPS는 현재 태그 말고는 지우지만 GHCR 쪽은 정리하지 않는다.
- VPS host key가 바뀌면 `ci.yml`의 `VPS_HOST_KEY`를 고칠 때까지 배포가 실패한다.
- [빌드 스크립트](../../scripts/build-images.sh)는 GHCR의 `buildcache-<서비스>`에 BuildKit 캐시를 분리한다. 캐시 저장 실패는 이미지 배포를 막지 않는다.
- vps-infra에서 두 토픽과 전용 발행 계정 `info-ci`를 먼저 배포한다(vps-infra ADR 0023). 이 저장소의 Actions variable `NTFY_URL`은 `https://ntfy.kkh-hub.tech`, secret `NTFY_TOKEN`은 vps-infra 운영 SOPS의 `NTFY_INFO_TOKEN`을 사용한다. 앱 컨테이너에 토큰을 전달하지 않는다.
