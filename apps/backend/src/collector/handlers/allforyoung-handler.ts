/** 요즘것들 공모전 중 IT/AI/데이터 태그가 붙은 공고만 가져온다. */
import { setTimeout as sleep } from 'node:timers/promises';
import type { EntryDraft } from '../../shared/entry-draft.ts';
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

type PostDetail = {
  success: boolean;
  data: { id: number; start_date: string; end_at: string | null; is_permanent: boolean };
};

/** 목록의 D-N은 수집 시각에 따라 하루 어긋날 수 있어서 상세 API의 접수 날짜만 보완한다. */
export const allforyoungHandler = defineHandler<Record<string, never>>({
  async fetchEntries(_params, { httpClient }) {
    const drafts: EntryDraft[] = [];
    // 다른 Feed의 수집이 밀리지 않도록 최신 두 페이지까지만 순차 요청한다.
    for (let page = 1; page <= 2; page++) {
      const result = await httpClient<FeedPage>(API + '/feed/', {
        query: { category: '공모전', tags: IT_TAG, order: 'latest', page, per_page: PAGE_SIZE },
      });
      if (!result.success || !Array.isArray(result.data)) throw new Error('요즘것들 공모전 목록을 읽을 수 없습니다');
      for (const { type, data: post } of result.data) {
        if (type !== 'post' || post.category !== '공모전' || post.is_expired || !post.tags.some(tag => tag.id === IT_TAG)) continue;
        if (!Number.isSafeInteger(post.id) || !post.title) continue;
        await sleep(500);
        const { data, success } = await httpClient<PostDetail>(`${API}/posts/${post.id}/`);
        if (!success || data.id !== post.id || !data.start_date || (!data.is_permanent && !data.end_at)) {
          throw new Error(`요즘것들 공고 ${post.id}의 접수 일정을 읽을 수 없습니다`);
        }
        drafts.push({
          externalId: String(post.id),
          url: `https://www.allforyoung.com/posts/${post.id}`,
          title: post.title.trim(),
          author: post.organization,
          extra: {
            startDate: data.start_date,
            deadline: data.is_permanent ? undefined : data.end_at,
            alwaysOpen: data.is_permanent,
            tags: post.tags.map(tag => tag.name),
          },
          raw: post,
        });
      }
      if (!result.meta.pagination.has_next) break;
    }
    return drafts;
  },
});
