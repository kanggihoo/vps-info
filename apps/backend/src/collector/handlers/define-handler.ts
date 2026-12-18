/** Handler의 계약(ADR-0006). 모든 Handler는 `defineHandler`로 만든다. */
import type { EntryDraft } from '../../shared/entry-draft.ts';
import type { HttpClient } from '../http-client.ts';

/** 코어가 Handler에 넘겨주는 것. */
export type HandlerContext = {
  /** 타임아웃·재시도가 설정된 HTTP 클라이언트. Handler는 이것만 쓴다. */
  httpClient: HttpClient;
  /**
   * Ranked Feed가 가져올 순위 수(DB `feed.rank_limit`, ADR-0009). Standard Feed는 비어 있다.
   * 요청 수가 개수에 비례하는 Handler만 쓰면 된다. 코어가 돌려받은 목록을 이 개수로 자른다.
   */
  rankLimit?: number;
};

/**
 * 한 종류의 Feed를 수집하는 방법.
 *
 * @typeParam Params - Feed 선언에서 넘겨주는 파라미터. Feed 선언을 컴파일할 때 검사된다.
 */
export type Handler<Params> = {
  /**
   * 정보원에서 가져온 것을 Entry 목록으로 바꿔 돌려준다. 재시도·저장·0건 판정은 하지 않는다.
   * 정보원이 준 순서를 지킨다. Ranked Feed에서는 이 순서가 Rank다(ADR-0009).
   */
  fetchEntries(params: Params, context: HandlerContext): Promise<EntryDraft[]>;
};

/** Handler를 선언한다. 파라미터 타입을 붙이기 위한 함수이며 실행 시에는 아무 일도 하지 않는다. */
export function defineHandler<Params>(handler: Handler<Params>): Handler<Params> {
  return handler;
}
