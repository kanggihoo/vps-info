/** vps-info CLI. 쓰기 동작은 사용자가 --apply 또는 outbox flush를 명시할 때만 실행한다. */
import { parseArgs } from 'node:util';
import { feedDefinitions, findFeedDefinition, supportsContentPrefetch } from '@trendboda/backend/feed-definitions';
import { missingEntries, settings } from './api.ts';
import { openOutbox } from './outbox.ts';
import { sync } from './sync.ts';

const help = `vps-info feeds list
vps-info content status [--feed ID] [--from ISO] [--to ISO]
vps-info content backfill --feed ID (--all | --limit N) [--from ISO] [--to ISO] [--apply]
vps-info outbox list [--feed ID]
vps-info outbox flush [--feed ID]
모든 명령은 --json을 지원합니다. backfill은 기본 미리보기입니다. --all은 해당 기간 전체를 뜻합니다.`;

function parse(args: string[]) {
  const { positionals, values } = parseArgs({ args, allowPositionals: true, options: {
    feed: { type: 'string' }, from: { type: 'string' }, to: { type: 'string' }, limit: { type: 'string' },
    all: { type: 'boolean' }, apply: { type: 'boolean' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } });
  const command = positionals.join(' ');
  const options: Record<string, string[]> = {
    'feeds list': [], 'content status': ['feed', 'from', 'to'],
    'content backfill': ['feed', 'from', 'to', 'limit', 'all', 'apply'],
    'outbox list': ['feed'], 'outbox flush': ['feed'],
  };
  if (values.help || !args.length) return { command: 'help', values };
  if (!Object.hasOwn(options, command) || Object.keys(values).some((key) => key !== 'json' && !options[command].includes(key))) {
    throw new Error(help);
  }
  if (values.feed !== undefined) {
    const definition = findFeedDefinition(values.feed);
    if (!definition || !supportsContentPrefetch(definition)) throw new Error('지원하지 않는 Feed입니다.');
  }
  if (command === 'content backfill' && (!values.feed || Boolean(values.all) === (values.limit !== undefined))) {
    throw new Error('--feed와 --all 또는 --limit 중 하나를 지정하세요.');
  }
  if (values.limit !== undefined && (!Number.isSafeInteger(Number(values.limit)) || Number(values.limit) < 1)) {
    throw new Error('--limit은 양의 정수여야 합니다.');
  }
  if ([values.from, values.to].some((date) => date !== undefined && !Number.isFinite(Date.parse(date))) ||
      (values.from && values.to && Date.parse(values.from) >= Date.parse(values.to))) throw new Error('조회 기간을 확인하세요.');
  return { command, values };
}

/** 전송 본문과 인증 정보는 출력에서 제외한다. */
export async function run(args: string[], env = process.env, request = fetch) {
  const { command, values } = parse(args);
  if (command === 'help') return { output: help, code: 0 };
  const print = (data: unknown) => JSON.stringify(data, null, values.json ? undefined : 2);
  if (command === 'feeds list') {
    const feeds = feedDefinitions.filter(supportsContentPrefetch).map(({ id, title }) => ({ id, title }));
    return { output: values.json ? print(feeds) : feeds.map(({ id, title }) => id + '\t' + title).join('\n'), code: 0 };
  }
  const config = settings(env);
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
  const result = await sync(config, { feed: values.feed, from: values.from, to: values.to,
    limit: values.limit ? Number(values.limit) : undefined, apply: Boolean(values.apply), flush: command === 'outbox flush' }, request);
  return { output: print(result), code: result.stopped ? 2 : result.failed ? 1 : 0 };
}
