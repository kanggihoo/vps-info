import { describe, expect, it } from 'vitest';
import type { HttpClient } from '../http-client.ts';
import { rssHandler } from './rss-handler.ts';

/** URL과 상관없이 정해진 본문을 돌려주는 가짜 HTTP 클라이언트. */
const fakeHttpClientReturning = (body: string) => (async () => body) as unknown as HttpClient;

const RSS_XML = `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Example</title>
  <item>
    <title>첫 글</title><link>https://example.com/first</link>
    <guid>first-guid</guid><pubDate>Tue, 22 Sep 2026 10:00:00 GMT</pubDate>
    <description>${'가'.repeat(600)}</description>
  </item>
  <item><title>링크 없는 글</title></item>
</channel></rss>`;

const YOUTUBE_ATOM_XML = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Channel</title>
  <entry>
    <id>yt:video:abc123</id><title>영상 제목</title>
    <link rel="alternate" href="https://www.youtube.com/watch?v=abc123"/>
    <author><name>채널 이름</name></author>
    <published>2026-09-22T23:00:10+00:00</published>
  </entry>
</feed>`;

const PRODUCT_HUNT_ATOM_XML = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <entry>
    <id>tag:www.producthunt.com,2005:Post/1</id><title>Cuey</title>
    <link rel="alternate" href="https://www.producthunt.com/products/cuey"/>
    <content type="html">          &lt;p&gt;
            Compare answers in one tab.
          &lt;/p&gt;
          &lt;p&gt;&lt;a href="x"&gt;Discussion&lt;/a&gt; | &lt;a href="y"&gt;Link&lt;/a&gt;&lt;/p&gt;
</content>
  </entry>
</feed>`;

describe('rssHandler', () => {
  it('RSS 항목을 EntryDraft로 바꾸고, 링크나 제목이 없는 항목은 버린다', async () => {
    const drafts = await rssHandler.fetchEntries({ url: 'https://example.com/rss' }, { httpClient: fakeHttpClientReturning(RSS_XML) });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({
      url: 'https://example.com/first',
      title: '첫 글',
      externalId: 'first-guid',
      publishedAt: new Date('2026-09-22T10:00:00Z'),
    });
    expect(drafts[0].summary).toHaveLength(500); // 요약은 500자로 자른다
    expect(drafts[0].raw).toBeDefined();
  });

  it('YouTube 채널의 Atom 피드는 id를 고유 식별자로 쓴다', async () => {
    const drafts = await rssHandler.fetchEntries(
      { url: 'https://www.youtube.com/feeds/videos.xml?channel_id=x' },
      { httpClient: fakeHttpClientReturning(YOUTUBE_ATOM_XML) },
    );
    expect(drafts).toEqual([
      expect.objectContaining({
        url: 'https://www.youtube.com/watch?v=abc123',
        title: '영상 제목',
        externalId: 'yt:video:abc123',
        publishedAt: new Date('2026-09-22T23:00:10Z'),
      }),
    ]);
  });

  it('요약은 본문 HTML의 태그를 걷어내고 공백을 합친 평문이다', async () => {
    const drafts = await rssHandler.fetchEntries(
      { url: 'https://www.producthunt.com/feed' },
      { httpClient: fakeHttpClientReturning(PRODUCT_HUNT_ATOM_XML) },
    );
    expect(drafts[0].summary).toBe('Compare answers in one tab. Discussion | Link');
  });

  it('RSS 2.0 안에 중첩 <author><name>…</name></author> 객체가 와도 작성자 이름 문자열을 꺼낸다', async () => {
    const googleBlogRssXml = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0"><channel><title>Google</title>
  <item>
    <title>중첩 작성자 글</title><link>https://blog.google/post-1/</link>
    <guid>https://blog.google/post-1/</guid><pubDate>Thu, 17 Dec 2026 17:00:00 +0000</pubDate>
    <description>&lt;img src="https://example.com/a.webp"&gt;요약 문장</description>
    <author xmlns:author="http://www.w3.org/2005/Atom"><name>Pranav Palleti</name><title>Research Product Manager</title></author>
  </item>
  <item>
    <title>빈 작성자 글</title><link>https://blog.google/post-2/</link>
    <guid>https://blog.google/post-2/</guid>
    <author xmlns:author="http://www.w3.org/2005/Atom"><name>   </name></author>
  </item>
  <item>
    <title>문자열 작성자 글</title><link>https://blog.google/post-3/</link>
    <guid>https://blog.google/post-3/</guid>
    <author>  Google Team  </author>
  </item>
</channel></rss>`;
    const drafts = await rssHandler.fetchEntries(
      { url: 'https://blog.google/innovation-and-ai/technology/ai/rss/' },
      { httpClient: fakeHttpClientReturning(googleBlogRssXml) },
    );
    expect(drafts[0].author).toBe('Pranav Palleti');
    expect(drafts[0].summary).toBe('요약 문장');
    expect(drafts[1].author).toBeUndefined();
    expect(drafts[2].author).toBe('Google Team');
  });

  it('description 없이 content:encoded만 있는 RSS에서도 요약을 뽑는다', async () => {
    const mediumXml = `<?xml version="1.0"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/"><channel><title>Medium</title>
  <item>
    <title>장애 대응기</title><link>https://medium.com/daangn/post-1</link>
    <guid>https://medium.com/p/post-1</guid><pubDate>Mon, 14 Dec 2026 01:52:14 GMT</pubDate>
    <content:encoded><![CDATA[<p>트래픽 안정성을 개선한 과정입니다.</p>]]></content:encoded>
  </item>
</channel></rss>`;
    const drafts = await rssHandler.fetchEntries({ url: 'https://medium.com/feed/daangn' }, { httpClient: fakeHttpClientReturning(mediumXml) });
    expect(drafts[0].summary).toBe('트래픽 안정성을 개선한 과정입니다.');
  });

  it('urlPrefix를 지정하면 해당 주소로 시작하는 항목만 남긴다', async () => {
    const mixedAtom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Vercel</title>
  <entry>
    <id>https://vercel.com/changelog/sdk-update</id><title>SDK Update</title>
    <link rel="alternate" href="https://vercel.com/changelog/sdk-update"/>
    <published>2026-12-17T10:00:00Z</published>
  </entry>
  <entry>
    <id>https://vercel.com/blog/linux-kernel</id><title>Patching the Linux kernel</title>
    <link rel="alternate" href="https://vercel.com/blog/linux-kernel"/>
    <published>2026-12-16T10:00:00Z</published>
  </entry>
</feed>`;
    const drafts = await rssHandler.fetchEntries(
      { url: 'https://vercel.com/atom', urlPrefix: 'https://vercel.com/blog/' },
      { httpClient: fakeHttpClientReturning(mixedAtom) },
    );
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ url: 'https://vercel.com/blog/linux-kernel', title: 'Patching the Linux kernel' });
  });
});
