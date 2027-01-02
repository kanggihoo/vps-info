/** 로컬에서 가져온 본문만 채운다. 사용자의 읽음 기록과 VPS의 도메인 상태는 유지한다(ADR-0023). */
import { and, eq, ne } from 'drizzle-orm';
import type { EntryContentPayload } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { entry, entryContent } from '../../db/schema.ts';
import { findFeedDefinition, supportsLocalContentSync } from '../../feed-definitions.ts';
import { readyContentFields } from '../../shared/entry-content.ts';

/** Entry의 출처를 확인한 뒤 저장한다. 기본은 ready가 아닌 행만 채우고, `overwrite: true`일 때만 기존 본문을 교체한다. */
export async function saveEntryContent(input: EntryContentPayload): Promise<'accepted' | 'duplicate' | 'mismatch'> {
  const { entryId, feedId, url } = input;
  const definition = findFeedDefinition(feedId);
  if (!definition || !supportsLocalContentSync(definition)) return 'mismatch';
  return database.transaction(async (transaction) => {
    const [target] = await transaction.select({ id: entry.id }).from(entry)
      .where(and(eq(entry.id, entryId), eq(entry.feedId, feedId), eq(entry.url, url))).for('share');
    if (!target) return 'mismatch';
    const content = { ...readyContentFields(input), fetchedAt: new Date() };
    const saved = await transaction.insert(entryContent).values({ entryId, ...content })
      .onConflictDoUpdate({
        target: entryContent.entryId,
        set: content,
        ...(input.overwrite === true ? {} : { setWhere: ne(entryContent.status, 'ready') }),
      })
      .returning({ id: entryContent.entryId });
    return saved.length ? 'accepted' : 'duplicate';
  });
}
