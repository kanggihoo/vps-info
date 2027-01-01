/**
 * 사람인 공고 상세 페이지(`relay/view?rec_idx=<id>`)를 상세요강 iframe 주소로 바꾼다.
 * 겉 페이지는 릴레이 셸만 내려오고 실제 본문(주요업무·자격요건·우대사항 등)은 `view-detail`에 있다.
 */
const SARAMIN_ORIGIN = 'https://www.saramin.co.kr';
const SARAMIN_VIEW_PATH = '/zf_user/jobs/relay/view';
const SARAMIN_DETAIL_PATH = '/zf_user/jobs/relay/view-detail';

/** 사람인 공고 `rec_idx`가 유효하면 `view-detail` iframe 주소를 돌려준다. */
export function saraminDetailUrl(url: string): string | undefined {
  const parsed = URL.parse(url);
  if (!parsed || parsed.origin !== SARAMIN_ORIGIN || parsed.pathname !== SARAMIN_VIEW_PATH) return undefined;
  const recIdx = parsed.searchParams.get('rec_idx');
  if (!recIdx || !/^\d+$/.test(recIdx)) return undefined;
  return `${SARAMIN_ORIGIN}${SARAMIN_DETAIL_PATH}?rec_idx=${recIdx}&rec_seq=0`;
}
