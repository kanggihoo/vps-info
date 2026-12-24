/** 요즘것들 공모전 중 IT/AI/데이터 태그가 붙은 공고만 가져온다. */
import { setTimeout as sleep } from 'node:timers/promises';
import { isCalendarDay } from '../../shared/calendar-day.ts';
import type { EntryDraft } from '../../shared/entry-draft.ts';
import { logger } from '../../shared/logger.ts';
import type { HttpClient } from '../http-client.ts';
import { defineHandler } from './define-handler.ts';

const API = 'https://api.allforyoung.com/api/v2';
const IT_TAG = 28;
const PAGE_SIZE = 24;

type Post = {
  id: number;
  category: string;
  title: string;
  organization?: string;
  tags: { id: number; name: string }[];
  is_expired: boolean;
};

type FeedPage = {
  success: boolean;
  data: { type: string; data: Post }[];
  meta: { pagination: { has_next: boolean } };
};

type Schedule = {
  id: number;
  start_date: string | null;
  end_at: string | null;
  is_permanent: boolean;
};

/** 삭제된 공고나 잘못된 일정은 건너뛴다. 일시적인 네트워크 오류는 코어에서 처리한다. */
async function fetchSchedule(httpClient: HttpClient, id: number): Promise<Schedule | undefined> {
  try {
    const { data, success } = await httpClient<{ success: boolean; data: Schedule | null }>(`${API}/posts/${id}/`);
    if (!success || !data || data.id !== id || typeof data.is_permanent !== 'boolean') return undefined;
    if (data.start_date !== null && !isCalendarDay(data.start_date)) return undefined;
    if (!data.is_permanent && !isCalendarDay(data.end_at)) return undefined;
    return data;
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'statusCode' in error && error.statusCode === 404) return undefined;
    throw error;
  }
}

/** 목록의 D-N은 수집 시각에 따라 하루 어긋날 수 있어서 상세 API의 접수 날짜만 보완한다. */
export const allforyoungHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    const drafts: EntryDraft[] = [];
    const skippedIds: number[] = [];
    // 다른 Feed의 수집이 밀리지 않도록 최신 두 페이지까지만 순차 요청한다.
    for (let page = 1; page <= 2; page++) {
      const result = await httpClient<FeedPage>(API + '/feed/', {
        query: { category: '공모전', tags: IT_TAG, order: 'latest', page, per_page: PAGE_SIZE },
      });
      if (!result.success || !Array.isArray(result.data) || typeof result.meta?.pagination?.has_next !== 'boolean') {
        throw new Error('요즘것들 공모전 목록을 읽을 수 없습니다');
      }
      for (const { type, data: post } of result.data) {
        if (type === 'ad') continue;
        if (type !== 'post' || !post || typeof post.category !== 'string' || !Array.isArray(post.tags) || typeof post.is_expired !== 'boolean') {
          throw new Error('요즘것들 공모전 목록 형식이 바뀌었습니다');
        }
        if (post.category !== '공모전' || post.is_expired || !post.tags.some(tag => tag.id === IT_TAG)) continue;
        if (!Number.isSafeInteger(post.id) || !post.title) continue;
        await sleep(500);
        const data = await fetchSchedule(httpClient, post.id);
        if (!data) {
          skippedIds.push(post.id);
          continue;
        }
        drafts.push({
          externalId: String(post.id),
          url: `https://www.allforyoung.com/posts/${post.id}`,
          title: post.title.trim(),
          author: post.organization,
          extra: {
            startDate: data.start_date ?? undefined,
            deadline: data.is_permanent ? undefined : data.end_at,
            alwaysOpen: data.is_permanent,
            tags: post.tags.map(tag => tag.name),
          },
          raw: post,
        });
      }
      if (!result.meta.pagination.has_next) break;
    }
    if (skippedIds.length) {
      if (!drafts.length) throw new Error('요즘것들 공고의 접수 일정을 모두 읽지 못했습니다');
      logger.warn({ skippedIds }, '삭제되었거나 접수 일정을 읽을 수 없는 요즘것들 공고를 건너뛰었습니다');
    }
    return drafts;
  },
});
