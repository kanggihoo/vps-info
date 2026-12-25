/** Claude 변경 로그 개별 글에서 "이전 업데이트" 목록과 태그 라벨을 빼고 해당 글만 추출하는지 검증한다. */
import { describe, expect, it } from 'vitest';
import { isClaudeChangelogUrl, readClaudeChangelog } from './claude-changelog-page.ts';
import type { OriginalPage } from './original-page.ts';

const POST_URL = 'https://claude.com/ko/changelog/better-time-estimates';

const DETAIL_HTML = `<!doctype html><html><body><main>
  <div class="shell postShell">
    <div class="postRow">
      <div class="postHead">
        <div class="postIntro">
          <div><span>2026년 12월 21일</span></div>
          <div>
            <h1>Claude Opus 5.6 및 Claude Sonnet 5.6의 시간 추정 개선</h1>
            <p>이제 두 모델이 작업 소요 시간을 더 현실적으로 추정합니다.</p>
          </div>
        </div>
        <dl>
          <div><dt>제품</dt><dd><a href="/ko/changelog?product=claude-developer-platform">Claude Platform</a></dd></div>
          <div><dt>모델</dt><dd><a href="/ko/changelog?model=opus">Claude Opus</a></dd></div>
          <div><dt>계정 유형</dt><dd><a href="/ko/changelog?account=api">API</a></dd></div>
          <div><dt>관련 링크</dt><dd><ul>
            <li><a href="https://platform.claude.com/docs/ko/release-notes">릴리스 노트 [공식]</a></li>
            <li><a href="/ko/docs/guide">상대 가이드</a></li>
            <li><a href="javascript:alert(1)">차단할 링크</a></li>
            <li><a href="https://example.com/empty">   </a></li>
          </ul></dd></div>
          <div><dt>공유</dt><dd><button type="button">링크 복사</button></dd></div>
        </dl>
      </div>
      <article class="entry">
        <div class="w-richtext">
          <p>이제 API가 시스템 프롬프트에 작성 속도 안내를 추가합니다. 자세한 내용은 <a href="/ko/docs/timing">문서</a>와 <code>/status</code>를 확인하세요.</p>
          <p>Claude API 및 클라우드 플랫폼에서 활성화되어 있습니다.</p>
        </div>
      </article>
    </div>
    <section class="early">
      <h2>이전 업데이트</h2>
      <section data-day="">
        <article data-post="">
          <span>2026년 12월 21일</span>
          <h2><a href="/ko/changelog/claude-opus-5-6-data-retention">Claude Opus 5.6 및 데이터 보존</a></h2>
          <p>기업용 Opus 5.6의 데이터 보존 방식을 안내합니다.</p>
        </article>
        <article data-post="">
          <span>2026년 12월 19일</span>
          <h2><a href="/ko/changelog/also-shipped">이번 주 추가 출시 소식</a></h2>
          <p>다른 글의 요약이 본문에 섞이면 안 됩니다.</p>
        </article>
      </section>
    </section>
  </div>
</main></body></html>`;

const makePage = (html: string, finalUrl = POST_URL): OriginalPage => ({
  finalUrl,
  status: 200,
  contentType: 'text/html; charset=utf-8',
  html,
});

describe('isClaudeChangelogUrl', () => {
  it('한국어·영어 개별 변경 로그 주소만 참을 돌려준다', () => {
    expect(isClaudeChangelogUrl('https://claude.com/ko/changelog/better-time-estimates')).toBe(true);
    expect(isClaudeChangelogUrl('https://claude.com/changelog/better-time-estimates/')).toBe(true);
    expect(isClaudeChangelogUrl('https://claude.com/ko-kr/changelog/better-time-estimates?ref=feed')).toBe(true);
    expect(isClaudeChangelogUrl('https://claude.com/ko/changelog')).toBe(false);
    expect(isClaudeChangelogUrl('https://claude.com/ko/changelog?product=claude-code')).toBe(false);
    expect(isClaudeChangelogUrl('https://claude.com/changelog/rss.xml')).toBe(false);
    expect(isClaudeChangelogUrl('https://claude.com/ko/changelog/a/b')).toBe(false);
    expect(isClaudeChangelogUrl('https://example.com/ko/changelog/better-time-estimates')).toBe(false);
    expect(isClaudeChangelogUrl('not-a-url')).toBe(false);
  });
});

describe('readClaudeChangelog', () => {
  it('이전 업데이트 목록과 빈 메타데이터 라벨을 빼고 해당 글의 리드·본문·관련 링크만 추출한다', async () => {
    const view = await readClaudeChangelog(makePage(DETAIL_HTML));

    expect(view.title).toBe('Claude Opus 5.6 및 Claude Sonnet 5.6의 시간 추정 개선');
    expect(view.siteName).toBe('Claude');
    expect(view.byline).toBeNull();
    expect(view.markdown).toContain('이제 두 모델이 작업 소요 시간을 더 현실적으로 추정합니다.');
    expect(view.markdown).toContain('[문서](https://claude.com/ko/docs/timing)');
    expect(view.markdown).toContain('`/status`');
    expect(view.markdown).toContain('## 관련 링크');
    expect(view.markdown).toContain('- [릴리스 노트 \\[공식\\]](https://platform.claude.com/docs/ko/release-notes)');
    expect(view.markdown).toContain('- [상대 가이드](https://claude.com/ko/docs/guide)');
    expect(view.markdown).not.toContain('이전 업데이트');
    expect(view.markdown).not.toContain('Claude Opus 5.6 및 데이터 보존');
    expect(view.markdown).not.toContain('이번 주 추가 출시 소식');
    expect(view.markdown).not.toContain('제품');
    expect(view.markdown).not.toContain('계정 유형');
    expect(view.markdown).not.toContain('공유');
    expect(view.markdown).not.toContain('javascript:');
  });

  it('본문이 리드 문장으로 시작하면 리드를 중복해서 붙이지 않고 관련 링크가 없으면 생략한다', async () => {
    const html = `<main>
      <h1>짧은 업데이트</h1>
      <p>본문과 같은 첫 문장입니다.</p>
      <dl><div><dt></dt><dd><ul><li><a href="https://claude.com/docs">안내</a></li></ul></dd></div></dl>
      <article><p>본문과 같은 첫 문장입니다. 이어지는 설명입니다.</p></article>
    </main>`;

    const view = await readClaudeChangelog(makePage(html));

    expect(view.markdown.match(/본문과 같은 첫 문장입니다\./g)).toHaveLength(1);
    expect(view.markdown).toContain('## 관련 링크\n\n- [안내](https://claude.com/docs)');
  });

  it('리드·관련 링크가 없는 최소 구조에서도 본문만 깔끔하게 뽑는다', async () => {
    const html = `<main><article><p>본문만 있는 변경 로그입니다.</p></article></main>`;

    const view = await readClaudeChangelog(makePage(html));

    expect(view.title).toBeNull();
    expect(view.markdown).toBe('본문만 있는 변경 로그입니다.');
  });

  it('본문 article이 없거나 비어 있으면 empty 실패를 던진다', async () => {
    const onlyRelatedHtml = `<main><section><article data-post=""><h2>다른 글</h2><p>요약</p></article></section></main>`;
    const emptyBodyHtml = `<main><h1>제목</h1><article><div>   </div></article></main>`;

    await expect(readClaudeChangelog(makePage(onlyRelatedHtml))).rejects.toMatchObject({ reason: 'empty' });
    await expect(readClaudeChangelog(makePage(emptyBodyHtml))).rejects.toMatchObject({ reason: 'empty' });
  });
});
