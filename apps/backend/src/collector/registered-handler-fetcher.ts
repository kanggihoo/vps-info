/** 수집기가 Fetch Attempt에 넘기는 기본 EntryFetcher. 등록된 Handler에 공통 HTTP 클라이언트를 주입한다(ADR-0006). */
import type { EntryFetcher } from '../shared/fetch-attempt.ts';
import type { Handler } from './handlers/define-handler.ts';
import { handlers } from './handlers/index.ts';
import { httpClient } from './http-client.ts';

/** 등록된 Handler에 공통 HTTP 클라이언트를 주입해 부른다. 실제 수집에서 쓰는 기본값이다. */
export const fetchEntriesWithRegisteredHandler: EntryFetcher = (definition, rankLimit) => {
  // handler 이름과 params의 짝은 FeedDefinition 타입이 이미 검사했다.
  const handler = handlers[definition.handler] as Handler<typeof definition.params>;
  return handler.fetchEntries(definition.params, { httpClient, rankLimit });
};
