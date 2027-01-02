/** vps-info CLI. 쓰기 동작은 사용자가 --apply를 명시할 때만 실행한다. */
import { parseArgs } from 'node:util';
import { feedDefinitions, findFeedDefinition, supportsLocalContentSync } from '@trendboda/backend/feed-definitions';
import { isBriefingKind } from '@trendboda/backend/ingest-validation';
import { missingEntries, settings } from './api.ts';
import { openOutbox } from './outbox.ts';
import { sync } from './sync.ts';
import { fetchBriefing, publish, retryLegacy } from './briefing.ts';
import { queries, read } from './read.ts';

const help = `vps-info feeds list [--remote]
vps-info feeds rank ID
vps-info entries list [--date-by published|first-seen] [--feed ID[,ID]] [--since 7d|24h | --from ISO] [--to ISO] [--limit N]
vps-info entries get ID
vps-info entries body ID
vps-info entries original ID
vps-info bookmarks list
vps-info briefing list [--kind briefing.daily|briefing.last30days] [--limit N]
vps-info briefing fetch [--feed ID[,ID]] [--since 7d|24h | --from ISO] [--to ISO]
vps-info briefing push FILE [--dry-run | --apply]
vps-info briefing retry-legacy FILE [--apply]
vps-info briefing pending
vps-info briefing flush --apply
vps-info content status [--feed ID] [--from ISO] [--to ISO]
vps-info content backfill --feed ID (--all | --limit N) [--from ISO] [--to ISO] [--apply]
vps-info content refresh --entry ID[,ID] [--apply]
vps-info outbox list [--feed ID]
vps-info outbox flush [--feed ID] --apply
모든 명령은 --json을 지원합니다. 저장 및 재전송에는 --apply가 필요합니다.
entries list는 게시일(없으면 첫 수집일) 기준이며 날짜만 쓰면 한국 자정입니다. 본문 보완과 브리핑은 첫 수집일 기준입니다.
단일 Feed 기간 생략 시 최신 20건, 여러 Feed는 기본 24시간입니다. body는 저장본, original은 로컬 원문 요청입니다.
briefing fetch의 draft를 작성해 push로 검증합니다. backfill·refresh는 기본 미리보기입니다. --all은 해당 기간 전체를 뜻합니다.`;

function parse(args: string[]) {
  const { positionals, values, tokens } = parseArgs({ args, tokens: true, allowPositionals: true, options: {
    feed: { type: 'string' }, entry: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'string' },
    'date-by': { type: 'string' }, since: { type: 'string' }, remote: { type: 'boolean' }, kind: { type: 'string' }, 'dry-run': { type: 'boolean' },
    all: { type: 'boolean' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  const command = positionals.slice(0, 2).join(' ');
  const argument = positionals[2];
  const needsArgument = ['entries get', 'entries body', 'entries original', 'feeds rank', 'briefing push', 'briefing retry-legacy'].includes(command);
  const range = ['feed', 'since', 'from', 'to'];
  const options: Record<string, string[]> = {
    'feeds list': ['remote'], 'feeds rank': [], 'bookmarks list': [],
    'entries list': [...range, 'limit', 'date-by'], 'entries get': [], 'entries body': [], 'entries original': [],
    'briefing list': ['kind', 'limit'], 'briefing fetch': range, 'briefing push': ['apply', 'dry-run'],
    'briefing retry-legacy': ['apply'], 'briefing pending': [], 'briefing flush': ['apply'],
    'content status': ['feed', 'from', 'to'],
    'content backfill': ['feed', 'from', 'to', 'limit', 'all', 'apply'],
    'content refresh': ['entry', 'apply'],
    'outbox list': ['feed'], 'outbox flush': ['feed', 'apply'],
  };
  if (values.help || !args.length) return { command: 'help', argument, values };
  const flags = tokens.flatMap((token) => token.kind === 'option' ? [token.name] : []);
  if (new Set(flags).size !== flags.length) throw new Error('중복된 옵션입니다. 여러 Feed는 쉼표로 구분하세요.');
  if (positionals.length !== (needsArgument ? 3 : 2) || (needsArgument && !argument) || !Object.hasOwn(options, command) || Object.keys(values).some((key) => key !== 'json' && !options[command].includes(key))) {
    throw new Error(help);
  }
  if (command.startsWith('entries ') && needsArgument && (!/^[1-9]\d*$/.test(argument) || !Number.isSafeInteger(Number(argument)))) throw new Error('잘못된 Entry id입니다.');
  if (command === 'feeds rank' && !/^[a-zA-Z0-9_-]+$/.test(argument)) throw new Error('잘못된 Feed id입니다.');
  if (values.feed !== undefined && values.feed.split(',').some((id) => !/^[a-zA-Z0-9_-]+$/.test(id))) throw new Error('잘못된 Feed id입니다.');
  if ((values.apply && values['dry-run']) || (command.endsWith(' flush') && !values.apply)) throw new Error('전송에는 --apply만 지정하세요.');
  if (values.kind !== undefined && !isBriefingKind(values.kind)) throw new Error('지원하지 않는 브리핑 종류입니다.');
  if (command === 'briefing list' && Number(values.limit) > 100) throw new Error('브리핑은 최대 100건까지 조회할 수 있습니다.');
  if (values.from !== undefined) values.from = values.from.trim();
  if (values.to !== undefined) values.to = values.to.trim();
  if (values['date-by'] !== undefined && !['published', 'first-seen'].includes(values['date-by'])) throw new Error('지원하지 않는 날짜 기준입니다.');
  if (command === 'entries list') {
    for (const key of ['from', 'to'] as const) {
      const value = values[key];
      if (value && /^\d{4}-\d{2}-\d{2}$/.test(value)) values[key] = value + 'T00:00:00+09:00';
    }
  }
  if (values.since === '') throw new Error('기간을 확인하세요.');
  if (values.feed !== undefined && (command.startsWith('content ') || command.startsWith('outbox '))) {
    const definition = findFeedDefinition(values.feed);
    if (!definition || !supportsLocalContentSync(definition)) throw new Error('지원하지 않는 Feed입니다.');
  }
  if (command === 'content backfill' && (!values.feed || Boolean(values.all) === (values.limit !== undefined))) {
    throw new Error('--feed와 --all 또는 --limit 중 하나를 지정하세요.');
  }
  if (command === 'content refresh') {
    const ids = values.entry?.split(',') ?? [];
    if (!ids.length || ids.some((id) => !/^[1-9]\d*$/.test(id) || !Number.isSafeInteger(Number(id)))) {
      throw new Error('--entry에 쉼표로 구분한 양의 정수 Entry id를 지정하세요.');
    }
  }
  if (values.limit !== undefined && (!Number.isSafeInteger(Number(values.limit)) || Number(values.limit) < 1)) {
    throw new Error('--limit은 양의 정수여야 합니다.');
  }
  if ([values.from, values.to].some((date) => date !== undefined && !Number.isFinite(Date.parse(date))) ||
      (values.from && values.to && Date.parse(values.from) >= Date.parse(values.to))) throw new Error('조회 기간을 확인하세요.');
  return { command, argument, values };
}

/** 전송 본문과 인증 정보는 출력에서 제외한다. */
export async function run(args: string[], env = process.env, request = fetch) {
  const { command, argument, values } = parse(args);
  if (command === 'help') return { output: help, code: 0 };
  const print = (data: unknown) => JSON.stringify(data, null, values.json ? undefined : 2);
  if (command === 'feeds list' && !values.remote) {
    const feeds = feedDefinitions.filter(supportsLocalContentSync).map(({ id, title }) => ({ id, title }));
    return { output: values.json ? print(feeds) : feeds.map(({ id, title }) => id + '\t' + title).join('\n'), code: 0 };
  }
  const config = settings(env);
  if (command === 'briefing retry-legacy') {
    return { output: print(await retryLegacy(config, argument, Boolean(values.apply), request)), code: 0 };
  }
  if (command === 'briefing push' || command === 'briefing pending' || command === 'briefing flush') {
    const { result, code } = await publish(config, argument, Boolean(values.apply), request);
    return { output: print(result), code };
  }
  if (!command.startsWith('content ') && !command.startsWith('outbox ')) {
    const api = queries(config.base, request);
    const result = command === 'briefing fetch' ? await fetchBriefing(api, values) : await read(command, argument, values, api);
    return { output: print(result), code: 0 };
  }
  if (command === 'content status') {
    const counts = new Map<string, number>();
    let missing = 0;
    for await (const row of missingEntries(config.base, { feed: values.feed, from: values.from, to: values.to }, request)) {
      counts.set(row.feedId, (counts.get(row.feedId) ?? 0) + 1);
      missing++;
    }
    return { output: values.json ? print({ missing, feeds: Object.fromEntries(counts) })
      : ['미수집 ' + missing + '건', ...Array.from(counts, ([id, count]) => id + '\t' + count)].join('\n'), code: 0 };
  }
  if (command === 'outbox list') {
    const queue = openOutbox(config.path, config.base);
    try { return { output: print(queue.list(values.feed)), code: 0 }; }
    finally { queue.close(); }
  }
  const mode = !values.apply ? 'preview' : command === 'outbox flush' ? 'flush' : 'apply';
  const entryIds = command === 'content refresh' ? [...new Set(values.entry!.split(',').map(Number))] : undefined;
  const result = await sync(config, { feed: values.feed, from: values.from, to: values.to,
    limit: values.limit ? Number(values.limit) : undefined,
    entryIds, overwrite: command === 'content refresh' ? true : undefined, mode }, request);
  return { output: print(result), code: result.stopped ? 2 : result.failed ? 1 : 0 };
}
