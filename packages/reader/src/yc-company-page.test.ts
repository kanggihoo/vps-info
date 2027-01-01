import { describe, expect, it } from 'vitest';
import { ReaderFailure } from './original-page.ts';
import { isYcCompanyUrl, readYcCompany } from './yc-company-page.ts';

function makeCompanyHtml(props: unknown): string {
  const payload = JSON.stringify({ props }).replace(/"/g, '&quot;');
  return `<html><body><div id="app" data-page="${payload}"></div></body></html>`;
}

describe('isYcCompanyUrl', () => {
  it('YC 기업 상세 주소만 참이다', () => {
    expect(isYcCompanyUrl('https://www.ycombinator.com/companies/gatherhq')).toBe(true);
    expect(isYcCompanyUrl('https://www.ycombinator.com/launches/WI6-gatherhq')).toBe(false);
    expect(isYcCompanyUrl('https://example.org/companies/foo')).toBe(false);
  });
});

describe('readYcCompany', () => {
  it('회사 소개·창업자·링크·Launch YC 본문을 추출하고 채용 공고는 제외한다', () => {
    const html = makeCompanyHtml({
      company: {
        name: 'GatherHQ',
        batch_name: 'Fall 2026',
        one_liner: 'Applied AI for Enterprise GTM',
        long_description: 'AI agents that interview buyers.',
        website: 'https://www.gatherhq.com',
        location: 'San Francisco, CA',
        team_size: 10,
        year_founded: 2026,
        tags: ['AI', 'B2B'],
        founders: [{ full_name: 'Mayank', title: 'CEO', founder_bio: '3x founder' }],
      },
      launches: [
        {
          title: 'GatherHQ Launch',
          tagline: 'An API for how buyers think',
          body: 'We built an API for how buyers think.',
          total_vote_count: 42,
          ycdc_launch_url: 'https://www.ycombinator.com/launches/WI6-gatherhq',
        },
      ],
      jobPostings: [{ title: 'Software Engineer' }],
    });

    const view = readYcCompany(html);
    expect(view).toMatchObject({ title: 'GatherHQ', siteName: 'Y Combinator', byline: 'Fall 2026' });
    expect(view.markdown).toContain('AI agents that interview buyers.');
    expect(view.markdown).toContain('**Mayank** (CEO) — 3x founder');
    expect(view.markdown).toContain('## Launch YC');
    expect(view.markdown).toContain('We built an API for how buyers think.');
    expect(view.markdown).not.toContain('Software Engineer');
  });

  it('data-page가 없으면 empty 실패를 던진다', () => {
    expect(() => readYcCompany('<html></html>')).toThrow(ReaderFailure);
  });
});
