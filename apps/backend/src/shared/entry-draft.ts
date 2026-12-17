/** Handler·ingest API가 Fetch Attempt에 넘기는 아직 저장되지 않은 Entry의 형태. 수집기와 서버가 함께 쓴다. */

/**
 * Handler가 돌려주는 아직 저장되지 않은 Entry.
 * Dedup Key·First Seen 같은 값은 코어가 저장할 때 채운다.
 */
export type EntryDraft = {
  /** 원문 링크. */
  url: string;
  title: string;
  /** 정보원이 준 고유 식별자. 있으면 Dedup Key가 된다. */
  externalId?: string;
  /** 정보원이 준 게시 시각. 표시용이며 정렬에는 쓰지 않는다. */
  publishedAt?: Date;
  author?: string;
  /** 짧은 평문 요약. HTML이 아니다. */
  summary?: string;
  /** Feed마다 다른 필드 중 화면에 쓰는 것 가운데 변하지 않는 값(토론 링크, 언어 등). */
  extra?: Record<string, unknown>;
  /**
   * 수집할 때마다 바뀌는 수치(점수, 댓글 수 등). Ranked Feed는 Rank Snapshot에 매번 남기고,
   * Entry를 처음 저장할 때는 `extra`에 합쳐 처음 봤을 때의 값으로 둔다(ADR-0009).
   */
  metrics?: Record<string, unknown>;
  /** 정보원 원본. 내부 전용으로 보존한다(ADR-0003). */
  raw: unknown;
};
