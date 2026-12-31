# Project Instructions

코드를 작성하거나 변경하기 전에 다음 문서를 확인한다.

- [GLOSSARY.md](./GLOSSARY.md): 프로젝트의 도메인 용어를 따른다.
- [docs/adr/](./docs/adr/): 관련 아키텍처 결정을 따른다.
- [TypeScript conventions](./docs/conventions/typescript.md): 코드를 작성하거나 리팩터링할 때 따른다.
- [Logging conventions](./docs/conventions/logging.md): 로그를 쓰거나 로거 설정을 바꿀 때 따른다.
- [ADR template](./docs/adr/TEMPLATE.md): ADR을 새로 작성할 때 이 형식을 따른다.
- [Decisions later](./docs/adr/decisions-later.md): 아직 결정하지 않은 항목을 확인한다.
- [화면 디자인](./apps/web/DESIGN.md): `apps/web/` 화면을 만들거나 고칠 때 따른다. YAML 토큰을 바꾸면 `npm run design:tokens`로 `apps/web/src/styles/`를 다시 만든다.
- Feed 조사·추가·수정·운영·삭제와 Handler 변경은 [Feed 작업 흐름](./docs/guides/feed-workflow.md)을 따른다.
- Feed 선언을 바꾸면 [등록된 Feed](./docs/feeds.md)도 갱신한다.
- [DB 스키마 ERD](./docs/guides/erd.md): 마이그레이션을 추가할 때 테이블·컬럼 `COMMENT`도 함께 넣는다. ERD가 만들어지는 과정도 여기에 있다.
- [원티드 데이터 가져오기](./docs/sources/wanted.md): 원티드 Feed·Handler를 고칠 때 API 파라미터, 직군·직무 ID 표, 응답 필드 대응을 확인한다.

사용자가 반복 적용 가능한 코드 구조나 스타일 변경을 요청하면 코드와 convention 문서를 함께 갱신한다. 특정 기능에만 해당하는 일회성 지시는 convention으로 기록하지 않는다.

변경으로 도메인 용어나 아키텍처 결정이 달라지면 `GLOSSARY.md` 또는 관련 ADR도 함께 갱신한다.

Read [CONSTRAINTS.md](./CONSTRAINTS.md) before writing code. Do not weaken it to make a change pass.

## Code Review Rules

코드 리뷰(Standards 포함)에서는 [REVIEW.md](./REVIEW.md)를 읽고 변경 범위에 해당하는 기준을 적용한다.
