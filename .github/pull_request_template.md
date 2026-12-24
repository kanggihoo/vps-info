## 변경 내용
<!-- 무엇을 왜 바꿨는지 적는다. 커밋 메시지처럼 "~한다"로 쓴다. -->

## 확인한 방법
<!-- 테스트, 화면, 로컬 실행 등 직접 확인한 것. -->

## 체크리스트
- [ ] 도메인 용어가 달라졌다면 `GLOSSARY.md`를 고쳤다
- [ ] 아키텍처 결정이 달라졌다면 `docs/adr/`에 ADR을 추가하거나 고쳤다
- [ ] Feed 선언을 바꿨다면 `docs/feeds.md`를 고쳤다
- [ ] 마이그레이션을 추가했다면 테이블·컬럼 `COMMENT`를 넣었다
- [ ] `apps/web` 디자인 토큰을 바꿨다면 `npm run design:tokens`를 실행했다

> main에 병합되면 GitHub Actions가 검사 → 이미지 빌드 → VPS 배포까지 바로 진행한다. 병합 전에 GitHub Actions `check:task` check가 통과했는지 본다.
