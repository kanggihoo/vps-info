/** 개인용 Feed Navigation Order의 조회·교체 규칙과 DB 접근. 정의는 코드, 배치는 DB가 소유한다(ADR-0016). */
import { eq } from 'drizzle-orm';
import type { FeedNavigationItem, FeedNavigationOrder } from '@trendboda/api-types';
import { database } from '../../db/database-client.ts';
import { feed, feedNavigationOrder } from '../../db/schema.ts';
import { feedDefinitions, feedGroupDefinitions, feedKind } from '../../feed-definitions.ts';

/** 저장 순서는 한 사람용이라 한 행(id 1)만 쓴다. */
const ORDER_ROW_ID = 1;

/** DB에 등록되고 코드에 선언된 Feed에서 화면의 줄 목록을 만든다. */
async function loadDeclaredOrder(): Promise<FeedNavigationOrder> {
  const rows = await database.select({ id: feed.id }).from(feed);
  const registeredIds = new Set(rows.map((row) => row.id));
  const groupIds = new Set(feedGroupDefinitions.map((group) => group.id));
  const order: FeedNavigationOrder = { standard: [], ranked: [] };
  for (const definition of feedDefinitions) {
    if (!registeredIds.has(definition.id)) continue;
    const item: FeedNavigationItem = definition.group && groupIds.has(definition.group.id)
      ? { kind: 'group', id: definition.group.id }
      : { kind: 'feed', id: definition.id };
    const section = order[feedKind(definition)];
    if (!section.some((candidate) => candidate.kind === item.kind && candidate.id === item.id)) section.push(item);
  }
  return order;
}

function itemKey(item: FeedNavigationItem): string {
  return `${item.kind}:${item.id}`;
}

/** 저장 순서에서 사라진 줄을 빼고, 새 줄을 선언 순서로 끝에 붙인다. */
function reconcileItems(saved: FeedNavigationItem[], declared: FeedNavigationItem[]): FeedNavigationItem[] {
  const remaining = new Map(declared.map((item) => [itemKey(item), item]));
  const result: FeedNavigationItem[] = [];
  for (const item of saved) {
    const key = itemKey(item);
    const current = remaining.get(key);
    if (current) { result.push(current); remaining.delete(key); }
  }
  return [...result, ...remaining.values()];
}

/** 받은 순서가 지금 선언된 줄을 빠짐없이, 중복 없이 한 번씩 담고 있으면 true다. */
function matchesDeclaredItems(received: FeedNavigationItem[], declared: FeedNavigationItem[]): boolean {
  const expected = new Set(declared.map(itemKey));
  const receivedKeys = received.map(itemKey);
  return receivedKeys.length === expected.size && new Set(receivedKeys).size === receivedKeys.length && receivedKeys.every((key) => expected.has(key));
}

/** 저장된 순서를 지금 선언에 맞춰 돌려준다. 저장된 순서가 없으면 선언 순서다. */
export async function loadFeedNavigationOrder(): Promise<FeedNavigationOrder> {
  const declared = await loadDeclaredOrder();
  const [saved] = await database.select({ standard: feedNavigationOrder.standardOrder, ranked: feedNavigationOrder.rankedOrder })
    .from(feedNavigationOrder).where(eq(feedNavigationOrder.id, ORDER_ROW_ID));
  return saved ? { standard: reconcileItems(saved.standard, declared.standard), ranked: reconcileItems(saved.ranked, declared.ranked) } : declared;
}

/**
 * 순서를 통째로 바꾼다. 화면이 본 목록과 지금 선언이 다르면 저장하지 않는다.
 *
 * @returns 받은 순서가 지금 선언된 줄과 맞지 않으면 `false`
 */
export async function replaceFeedNavigationOrder(order: FeedNavigationOrder): Promise<boolean> {
  const declared = await loadDeclaredOrder();
  if (!matchesDeclaredItems(order.standard, declared.standard) || !matchesDeclaredItems(order.ranked, declared.ranked)) return false;
  const values = { id: ORDER_ROW_ID, standardOrder: order.standard, rankedOrder: order.ranked, updatedAt: new Date() };
  await database.insert(feedNavigationOrder).values(values).onConflictDoUpdate({ target: feedNavigationOrder.id, set: values });
  return true;
}
