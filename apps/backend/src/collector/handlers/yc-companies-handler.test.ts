import { expect, it } from 'vitest';
import { selectBatchUrls, ycCompaniesHandler } from './yc-companies-handler.ts';

it('minYear 이상의 배치 API 주소만 선택한다', () => {
  const urls = selectBatchUrls({
    batches: {
      'winter-2027': { api: 'https://yc-oss.github.io/api/batches/winter-2027.json' },
      'fall-2026': { api: 'https://yc-oss.github.io/api/batches/fall-2026.json' },
      'fall-2025': { api: 'https://yc-oss.github.io/api/batches/fall-2025.json' },
      invalid: { api: 'http://example.org/bad.json' },
    },
  }, 2026);
  expect(urls).toEqual([
    'https://yc-oss.github.io/api/batches/winter-2027.json',
    'https://yc-oss.github.io/api/batches/fall-2026.json',
  ]);
});

it('선택된 배치 JSON을 중복 없이 EntryDraft로 변환한다', async () => {
  const responses: Record<string, unknown> = {
    'https://yc-oss.github.io/api/meta.json': {
      batches: {
        'winter-2027': { api: 'https://yc-oss.github.io/api/batches/winter-2027.json' },
        'winter-2025': { api: 'https://yc-oss.github.io/api/batches/winter-2025.json' },
      },
    },
    'https://yc-oss.github.io/api/batches/winter-2027.json': [
      {
        id: 32165,
        name: 'Rote',
        slug: 'rote',
        batch: 'Winter 2027',
        one_liner: 'AI-native insurance department',
        website: 'https://rote.example',
        all_locations: 'Ithaca, NY, USA',
        team_size: 2,
        tags: ['AI'],
      },
      {
        id: 32165,
        name: 'Rote Duplicate',
        slug: 'rote',
      },
    ],
  };
  const httpClient = async (url: string) => responses[url];
  const drafts = await ycCompaniesHandler.fetchEntries({ minYear: 2026 }, { httpClient } as never);
  expect(drafts).toHaveLength(1);
  expect(drafts[0]).toMatchObject({
    url: 'https://www.ycombinator.com/companies/rote',
    title: 'Rote',
    externalId: '32165',
    summary: 'AI-native insurance department',
    author: 'Winter 2027',
    extra: {
      batch: 'Winter 2027',
      website: 'https://rote.example',
      location: 'Ithaca, NY, USA',
      teamSize: 2,
      tags: ['Winter 2027', 'AI'],
    },
  });
});
