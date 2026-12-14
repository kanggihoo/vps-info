/** 정보원의 로컬 아이콘과 Feed별 서재 풍경. 출처는 apps/web/ASSETS.md에 있다. */
import { useState } from 'react';

const files: Record<string, string> = {
  geeknews: 'geeknews.png', claude: 'claude.svg', 'claude-dev-blog': 'claude-dev.svg',
  openai: 'openai.svg', hf: 'huggingface.svg', hellogithub: 'hellogithub.svg',
  openrouter: 'openrouter.png', higgsfield: 'higgsfield.png', hn: 'hacker-news.svg',
  trendshift: 'trendshift.png', producthunt: 'producthunt.ico', devto: 'devto.webp',
  starhistory: 'star-history.png', wanted: 'wanted.png', jumpit: 'jumpit.ico',
  saramin: 'saramin.ico', wevity: 'wevity.ico', linkareer: 'linkareer.png',
  dacon: 'dacon.png', indiehackers: 'indie-hackers.png',
};

/** 아이콘을 찾지 못하면 Feed 이름의 첫 글자를 대신 그린다. */
export function FeedMark({ id, title }: { id: string; title: string }) {
  const [failed, setFailed] = useState<string>();
  const file = files[id] ?? files[id.split('-')[0]];
  if (!file || failed === file)
    return <span aria-hidden className="grid size-4.5 shrink-0 place-items-center rounded-xs bg-muted text-micro-uppercase text-foreground">{title.charAt(0)}</span>;
  return <img className="size-4.5 shrink-0 rounded-xs object-contain" src={`/library/logos/${file}`} alt="" onError={() => setFailed(file)} />;
}

/** 원문에 딸린 이미지와 별개인 장식이다. 창 크기가 바뀌어도 같은 Feed는 같은 풍경을 쓴다. */
export function Landscape({ feedId }: { feedId: string }) {
  const variant = Array.from(feedId).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 4, 3);
  return <div aria-hidden className="library-landscape"
    style={{ backgroundImage: `var(--sky-${variant})` }} />;
}
