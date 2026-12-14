## AC-20, 2026-12-14, de7e0ee
Step: ADR-0023과 ADR-0019 결정 2·3, ADR-0017 결정 6의 상호 참조를 열어 보고 GLOSSARY의 Entry와 Reader Fetched At 정의를 대조했다.
Saw: ADR-0023 결정 1·5·6에 대체 대상이 명시되고 기존 결정에서 새 결정으로 연결된다. 용어집은 미리 수집한 원문과 사용자의 최초 읽기 성공을 구분한다.
Artifacts: evidence/ac-20-docs.txt

## AC-20, 2026-12-14, de7e0ee
Step: 별도 로컬 PostgreSQL 테스트 DB에서 GeekNews 목록 수집과 본문 수집 턴을 실행했다. 외부 사이트 응답만 429 세 번과 서로 다른 HTML 두 건으로 대체했다. 빌드된 화면에서 Entry를 열고 원문 읽기, 원문 다시 불러오기, 관리, GeekNews 본문 미리 수집 끄기를 차례로 눌렀다. 1440×900과 390×844에서 화면을 확인했다.
Saw: 목록 줄에는 배지가 없고 펼친 Entry에만 실패가 표시됐다. 읽기와 refresh=1이 모두 200을 반환했고 두 번째 HTML로 본문이 바뀌었다. 관리자 표에 example.org 차단, 3회, 다음 확인 시각, 429가 표시됐다. PATCH가 204를 반환하고 다시 조회한 설정은 꺼짐이었다. 원티드와 OpenRouter 버튼은 비활성 상태였다. 로컬에서 끈 LLM·DeepL은 503으로 표시됐다. 390px에서는 최근 오류가 글자 단위로 접혀 수정이 필요했다.
Artifacts: evidence/ac-20-failed.png, evidence/ac-20-reader.png, evidence/ac-20-admin.png, evidence/ac-20-mobile.png, evidence/ac-20-requests.txt

## AC-20, 2026-12-14, f1d8e6e
Step: 수정한 화면을 빌드해 같은 로컬 관리자 페이지를 새로 열었다. 390×844에서 장애 표를 가로로 스크롤한 뒤 1440×900에서 GeekNews 본문 미리 수집을 다시 켰다.
Saw: 문서와 화면 폭은 모두 390px이고 324px 영역 안에서 500px 표만 스크롤됐다. 다음 확인 시각과 최근 오류가 각각 한 줄로 읽힌다. 데스크톱에서 재조회 후 GeekNews 설정이 켜짐으로 표시됐다.
Artifacts: evidence/ac-20-mobile-fixed.png, evidence/ac-20-admin-fixed.png

## AC-20, 2026-12-14, 34a6d5e
Step: 리뷰 수정 후 ADR-0011·0017·0019·0023과 GLOSSARY, Feed 안내를 대조하고 같은 로컬 PostgreSQL 구성에서 원문 응답을 429 세 번과 HTML 두 건으로 대체했다. 새 빌드에서 GeekNews Entry 상세, 원문 읽기, 원문 다시 불러오기, 관리, GeekNews 본문 미리 수집 끄기 순서로 동작을 확인했다. 모바일에서 표를 오른쪽으로 스크롤했다.
Saw: 이전 ADR에서 대체된 결정을 따라가면 ADR-0023의 수집 시점과 읽음 신호 정의가 용어집과 일치한다. 실패 표시는 상세에만 보였다. 일반 읽기와 새로고침이 각각 200으로 응답하고 본문이 바뀌었다. 관리자 화면에서 미지원 버튼은 비활성이고 GeekNews는 204 응답 후 꺼짐으로 표시됐다. 390px 화면에서 429 오류 안내와 다음 확인 시각을 읽을 수 있었다. 외부 LLM·DeepL 설정은 비워 두었다.
Artifacts: evidence/ac-20-docs-review.txt, evidence/ac-20-failed-review.png, evidence/ac-20-reader-review.png, evidence/ac-20-admin-review.png, evidence/ac-20-mobile-review.png, evidence/ac-20-requests-review.txt

## AC-20, 2026-12-14, 3f3e8ac
Step: 변경한 ADR-0023과 ADR-0011·0017·0019, GLOSSARY의 참조와 수집·읽음 정책을 대조했다. 별도 PostgreSQL 테스트 DB에서 목록 수집과 본문 턴을 실행하고 404, 429(Retry-After 3600초) 응답을 주입했다. 로컬 빌드에서 GeekNews의 두 Entry를 차례로 열고 보류된 글의 원문 읽기와 원문 다시 불러오기를 눌렀다. 관리에서 미리 수집을 끄고 390px 화면으로 오류 표를 확인했다.
Saw: ADR-0023은 실제 요청 호스트, 429 즉시 차단, 5분·15분 재시도와 최종 실패를 구분한다. 목록에 실패 배지가 없고 404 글 상세에만 실패 문구가 표시됐다. 보류 글은 실패 문구 없이 직접 읽혔고 두 번의 200 응답으로 내용이 바뀌었다. 단건 조회에 ready가 표시됐다. 관리 화면에는 example.org 한 번 실패와 1시간 뒤 확인 시각, 429 원인이 남았다. 설정 PATCH는 204였고 미지원 Feed 버튼은 비활성 상태였다. LLM과 DeepL은 로컬 설정을 비워 두었다.
Artifacts: evidence/ac-20-retry-docs.txt, evidence/ac-20-retry-entries.json, evidence/ac-20-retry-failed.png, evidence/ac-20-retry-deferred.png, evidence/ac-20-retry-reader.png, evidence/ac-20-retry-ready.json, evidence/ac-20-retry-admin.png, evidence/ac-20-retry-mobile.png, evidence/ac-20-retry-requests.txt

## AC-20, 2026-12-14, 859c80d
Step: ADR-0019의 목록 상태 조회와 ADR-0017·0023, GLOSSARY를 대조했다. 로컬 테스트 DB에서 GeekNews에는 404와 429(대기 3600초), claude.dev 블로그에는 503(대기 7200초)을 응답하도록 외부 원문 호출만 대체했다. 08:44에 수집 후 404 글과 보류 글을 열고 보류 글에서 원문 읽기, 다시 불러오기, 관리, GeekNews 미리 수집 끄기를 눌렀다. 390px 화면에서 표를 가로로 이동했다.
Saw: 목록 조회가 원문 상태만 포함한다는 문서 참조가 연결됐다. 404에만 실패가 보였다. 보류 글의 직접 읽기와 갱신이 200으로 성공했고 본문이 갱신됐다. 설정은 204로 꺼졌다. 관리자에서 429는 차단과 09:44, 503은 실패 누적과 10:44로 구분됐다. 모바일 문서 폭과 화면 폭은 모두 390px이었다. LLM과 DeepL은 로컬 설정을 비워 두었다.
Artifacts: evidence/ac-20-final-docs.txt, evidence/ac-20-final-failed.txt, evidence/ac-20-final-deferred.txt, evidence/ac-20-final-admin.png, evidence/ac-20-final-mobile.txt, evidence/ac-20-final-requests.txt
