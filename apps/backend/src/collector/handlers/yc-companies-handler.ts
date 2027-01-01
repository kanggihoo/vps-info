/**
 * Y Combinator 배치별 스타트업 목록을 공개 JSON API(`yc-oss/api`)에서 가져오는 Handler.
 * `meta.json`에서 `minYear` 이상인 모든 배치를 동적으로 고르므로 이후 배치가 열려도 자동 포함된다.
 */
import { defineHandler } from './define-handler.ts';

const META_URL = 'https://yc-oss.github.io/api/meta.json';
const DEFAULT_MIN_YEAR = 2026;

export type YcCompaniesParams = {
  /** 이 연도 이상의 배치만 수집한다(기본 2026). */
  minYear?: number;
};

type YcMeta = {
  batches?: Record<string, { name?: string; count?: number; api?: string }>;
};

type YcCompanyItem = {
  id: number;
  name: string;
  slug: string;
  batch?: string;
  one_liner?: string;
  website?: string;
  all_locations?: string;
  team_size?: number;
  industries?: string[];
  tags?: string[];
};

function batchYear(batchKey: string): number | undefined {
  const matched = /(20\d{2})$/.exec(batchKey);
  return matched ? Number(matched[1]) : undefined;
}

/** `meta.json`에서 `minYear` 이상 배치의 API 주소만 골라 돌려준다. */
export function selectBatchUrls(meta: YcMeta, minYear: number): string[] {
  const entries = Object.entries(meta.batches ?? {});
  return entries
    .filter(([key, value]) => {
      const year = batchYear(key);
      return year !== undefined && year >= minYear && typeof value.api === 'string' && value.api.startsWith('https://');
    })
    .map(([, value]) => value.api!);
}

export const ycCompaniesHandler = defineHandler<YcCompaniesParams>({
  async fetchEntries(params, { httpClient }) {
    const minYear = params.minYear ?? DEFAULT_MIN_YEAR;
    const meta = await httpClient<YcMeta>(META_URL);
    const urls = selectBatchUrls(meta, minYear);
    const seen = new Set<string>();
    const results = [];

    for (const url of urls) {
      const companies = await httpClient<YcCompanyItem[]>(url);
      for (const company of companies) {
        const externalId = String(company.id);
        if (!company.slug?.trim() || !company.name?.trim() || seen.has(externalId)) continue;
        seen.add(externalId);
        const tags = [...new Set([company.batch, ...(company.industries ?? []), ...(company.tags ?? [])].filter((item): item is string => Boolean(item?.trim())))];
        results.push({
          url: `https://www.ycombinator.com/companies/${company.slug}`,
          title: company.name.trim(),
          externalId,
          summary: company.one_liner?.trim() || undefined,
          author: company.batch?.trim() || undefined,
          extra: {
            batch: company.batch || undefined,
            website: company.website || undefined,
            location: company.all_locations || undefined,
            teamSize: company.team_size || undefined,
            tags: tags.length > 0 ? tags : undefined,
          },
          raw: company,
        });
      }
    }

    return results;
  },
});
