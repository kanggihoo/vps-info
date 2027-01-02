/**
 * Y Combinator 스타트업 상세 페이지(`/companies/<slug>`)의 `data-page` JSON을 Markdown으로 바꾼다.
 * 회사 소개(`long_description`), 창업자, 외부 링크, 그리고 Launch YC 런칭 글(`launches[].body`) 전문을 포함한다.
 * 채용 공고(`jobPostings`)는 제외한다.
 */
import * as cheerio from 'cheerio';
import type { ReaderView } from '@trendboda/api-types';
import { ReaderFailure } from './original-page.ts';

type YcFounder = { full_name?: string; name?: string; title?: string; founder_bio?: string };
type YcLaunch = { title?: string; tagline?: string; body?: string; total_vote_count?: number; ycdc_launch_url?: string; url?: string };
type YcCompany = {
  name?: string;
  batch_name?: string;
  one_liner?: string;
  long_description?: string;
  website?: string;
  location?: string;
  team_size?: number;
  year_founded?: number;
  tags?: string[];
  github_url?: string;
  linkedin_url?: string;
  twitter_url?: string;
  founders?: YcFounder[];
};

/** YC 스타트업 상세 페이지 주소인지 확인한다. */
export function isYcCompanyUrl(url: string): boolean {
  return /^https:\/\/www\.ycombinator\.com\/companies\/[^/?#]+/.test(url);
}

function toHttpUrl(value: string | undefined): string | undefined {
  try {
    const parsed = new URL(value ?? '');
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? parsed.href : undefined;
  } catch {
    return undefined;
  }
}

/** `data-page` JSON에서 회사 정보와 Launch YC 본문(채용 공고 제외)을 뽑아 Markdown으로 돌려준다. */
export function readYcCompany(html: string): ReaderView {
  const rawPage = cheerio.load(html)('[data-page]').attr('data-page');
  let props: { company?: YcCompany; launches?: YcLaunch[] } | undefined;
  try {
    props = rawPage ? (JSON.parse(rawPage) as { props?: { company?: YcCompany; launches?: YcLaunch[] } }).props : undefined;
  } catch {
    props = undefined;
  }

  const company = props?.company;
  if (!company?.name?.trim()) throw new ReaderFailure('empty', 'Y Combinator 기업 정보를 찾지 못했습니다');

  const metaParts = [
    company.batch_name,
    company.location,
    company.team_size ? `팀 ${company.team_size}명` : undefined,
    company.year_founded ? `${company.year_founded}년 설립` : undefined,
  ].filter(Boolean);

  const sections: string[] = [];
  if (metaParts.length > 0) sections.push(metaParts.join(' · '));
  if (company.one_liner?.trim()) sections.push(`> ${company.one_liner.trim()}`);

  const links = [
    ['Website', toHttpUrl(company.website)],
    ['GitHub', toHttpUrl(company.github_url)],
    ['LinkedIn', toHttpUrl(company.linkedin_url)],
    ['X', toHttpUrl(company.twitter_url)],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  if (links.length > 0) sections.push(links.map(([label, href]) => `[${label}](${href})`).join(' · '));
  if (company.tags?.length) sections.push(`**태그:** ${company.tags.join(', ')}`);
  if (company.long_description?.trim()) sections.push(`## 회사 소개\n\n${company.long_description.trim()}`);

  const founders = (company.founders ?? [])
    .map((founder) => {
      const name = (founder.full_name || founder.name)?.trim();
      if (!name) return undefined;
      const role = founder.title?.trim() ? ` (${founder.title.trim()})` : '';
      const bio = founder.founder_bio?.trim() ? ` — ${founder.founder_bio.trim().replace(/\s+/g, ' ')}` : '';
      return `- **${name}**${role}${bio}`;
    })
    .filter((line): line is string => Boolean(line));
  if (founders.length > 0) sections.push(`## 창업자\n\n${founders.join('\n')}`);

  for (const launch of props?.launches ?? []) {
    const body = launch.body?.trim();
    if (!body) continue;
    const launchTitle = launch.title?.trim() || 'Launch YC';
    const launchUrl = toHttpUrl(launch.ycdc_launch_url || launch.url);
    const header = launchUrl ? `### [${launchTitle}](${launchUrl})` : `### ${launchTitle}`;
    const stats = [launch.tagline?.trim(), launch.total_vote_count !== undefined ? `추천 ${launch.total_vote_count}` : undefined]
      .filter(Boolean)
      .join(' · ');
    sections.push(['## Launch YC', header, stats || undefined, body].filter(Boolean).join('\n\n'));
  }

  const markdown = sections.join('\n\n').trim();
  if (!markdown) throw new ReaderFailure('empty', 'Y Combinator 기업 본문이 비어 있습니다');

  return {
    title: company.name.trim(),
    markdown,
    siteName: 'Y Combinator',
    byline: company.batch_name?.trim() || null,
  };
}
