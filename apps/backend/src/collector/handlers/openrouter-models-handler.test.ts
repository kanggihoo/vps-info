import { expect, it } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { openrouterModelsHandler } from './openrouter-models-handler.ts';

it('모델 id를 고유 식별자로 하고, 초 단위 등록 시각을 게시 시각으로 바꾼다', async () => {
  const model = { id: 'vendor/model', name: '모델', created: 1_758_000_000, description: '설명', context_length: 200_000, pricing: { prompt: '0.000001', completion: '0.000002' } };
  const httpClient = (async () => ({ data: [model] })) as unknown as HttpClient;

  const [draft] = await openrouterModelsHandler.fetchEntries({}, { httpClient });

  expect(draft).toMatchObject({
    url: 'https://openrouter.ai/vendor/model',
    title: '모델',
    externalId: 'vendor/model',
    publishedAt: new Date('2025-09-16T05:20:00Z'),
    extra: { contextLength: 200_000, promptPricePerToken: '0.000001', completionPricePerToken: '0.000002' },
  });
});
