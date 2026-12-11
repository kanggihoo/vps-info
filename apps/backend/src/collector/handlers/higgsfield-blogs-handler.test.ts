import { describe, expect, it } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { higgsfieldBlogsHandler, parseHiggsfieldBlogsPage } from './higgsfield-blogs-handler.ts';

const SAMPLE_HTML = `<!doctype html><html><body><script>
$_TSR.router=($R=>$R[0]={posts:[
  {id:"5c428aa8-54f0-4b06-b006-98eb0a26d6d8",folderId:"a363585b-7dd6-46aa-802e-f4efab3a43d0",state:"published",title:"How to Make Better AI Videos",subtitle:"<b>Credit saver</b> guide",slug:"better-ai-videos",contentUrl:"https://cdn.higgsfield.ai/blog/4d6aad57-b0cd-4292-a224-2b4a53a6adb9.bin",publishedAt:"2026-12-07T16:38:14.232Z",author:$R[46]={userId:"user_1",username:"youtubeteam"},likesCount:15,viewsCount:6715},
  {id:"697da430-58ff-4c3a-a4bb-a9430826d387",folderId:"5fe8350b-94b7-4f70-a478-c29d7c2e9bfa",state:"published",title:"21 HappyWan Prompts",subtitle:null,slug:"happywan-prompts",contentUrl:"https://cdn.higgsfield.ai/blog/11111111-2222-3333-4444-555555555555.bin",publishedAt:"2026-12-08T10:00:00.000Z",author:$R[46],likesCount:9,viewsCount:1200}
]});
</script></body></html>`;

describe('parseHiggsfieldBlogsPage', () => {
  it('TanStack Router 직렬화 스크립트에서 글 목록과 $R 참조 작성자를 순서대로 뽑는다', () => {
    const drafts = parseHiggsfieldBlogsPage(SAMPLE_HTML);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toMatchObject({
      url: 'https://higgsfield.ai/ko/@youtubeteam/blogs/better-ai-videos',
      title: 'How to Make Better AI Videos',
      externalId: '5c428aa8-54f0-4b06-b006-98eb0a26d6d8',
      author: 'youtubeteam',
      summary: 'Credit saver guide',
      metrics: { score: 15, viewsCount: 6715 },
    });
    expect(drafts[0].publishedAt?.toISOString()).toBe('2026-12-07T16:38:14.232Z');
    expect(drafts[1]).toMatchObject({
      url: 'https://higgsfield.ai/ko/@youtubeteam/blogs/happywan-prompts',
      title: '21 HappyWan Prompts',
      externalId: '697da430-58ff-4c3a-a4bb-a9430826d387',
      author: 'youtubeteam',
      summary: undefined,
      metrics: { score: 9, viewsCount: 1200 },
    });
  });

  it('직렬화 스크립트가 없으면 빈 목록을 돌려준다', () => {
    expect(parseHiggsfieldBlogsPage('<html><body><p>empty</p></body></html>')).toEqual([]);
  });
});

describe('higgsfieldBlogsHandler', () => {
  it('커뮤니티 블로그 목록 페이지를 요청해 EntryDraft 목록으로 바꾼다', async () => {
    let requestedUrl = '';
    const httpClient = (async (url: string) => {
      requestedUrl = url;
      return SAMPLE_HTML;
    }) as unknown as HttpClient;

    const drafts = await higgsfieldBlogsHandler.fetchEntries({}, { httpClient });
    expect(requestedUrl).toBe('https://higgsfield.ai/ko/community/blogs');
    expect(drafts).toHaveLength(2);
  });
});
