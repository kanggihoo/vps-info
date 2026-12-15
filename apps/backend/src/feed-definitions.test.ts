import { describe, expect, it } from 'vitest';
import { feedDefinitions, feedGroupDefinitions, feedKind, findFeedDefinition } from './feed-definitions.ts';

describe('feedDefinitions', () => {
  it('Feed id가 겹치지 않는다', () => {
    const ids = feedDefinitions.map((definition) => definition.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});

describe('findFeedDefinition·feedKind', () => {
  it('선언된 id는 선언을, 선언에 없는 id는 undefined를 돌려준다', () => {
    expect(findFeedDefinition('hn-best')?.title).toBe('Hacker News Best');
    expect(findFeedDefinition('removed-feed')).toBeUndefined();
  });

  it('kind를 생략한 Feed는 standard, 선언한 Feed는 그 종류다', () => {
    expect(feedKind(findFeedDefinition('geeknews')!)).toBe('standard');
    expect(feedKind(findFeedDefinition('hn-best')!)).toBe('ranked');
  });

  it('외부가 수집을 깨우는 Feed는 원티드 Feed뿐이다(ADR-0014)', () => {
    const externallyScheduled = feedDefinitions.filter((definition) => definition.scheduledExternally);
    expect(externallyScheduled.length).toBeGreaterThan(0);
    expect(feedDefinitions.filter((definition) => definition.handler === 'wanted')).toEqual(externallyScheduled);
  });
});

describe('feedGroupDefinitions (ADR-0010)', () => {
  it.each(feedGroupDefinitions)('$id: 선언된 축과 값만 쓰고, 변형이 겹치지 않으며, 종류가 모두 같다', (group) => {
    const members = feedDefinitions.filter((definition) => definition.group?.id === group.id);
    expect(members.length).toBeGreaterThan(1);

    for (const member of members) {
      const variant = member.group?.variant ?? {};
      expect(Object.keys(variant).toSorted()).toEqual(group.axes.map((axis) => axis.key).toSorted());
      for (const axis of group.axes) expect(axis.values.map((axisValue) => axisValue.value)).toContain(variant[axis.key]);
    }

    const variantKeys = members.map((member) => group.axes.map((axis) => member.group?.variant[axis.key]).join('/'));
    expect(new Set(variantKeys).size).toBe(members.length);
    expect(new Set(members.map((member) => feedKind(member))).size).toBe(1);
  });

  it('Feed가 가리키는 Group은 모두 선언되어 있다', () => {
    const groupIds = new Set(feedGroupDefinitions.map((group) => group.id));
    for (const definition of feedDefinitions) if (definition.group) expect(groupIds).toContain(definition.group.id);
  });
});
