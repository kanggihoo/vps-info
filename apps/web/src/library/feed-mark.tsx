/** 정보원의 로컬 아이콘과 Feed별 서재 풍경. 출처는 apps/web/ASSETS.md에 있다. */
import { useState } from 'react';
import { cn } from 'cn';

const files: Record<string, string> = {
  geeknews: 'geeknews.png', claude: 'claude.svg', 'claude-dev-blog': 'claude-dev.svg',
  'codex-reset': 'codex-reset.svg',
  openai: 'openai.svg', hf: 'huggingface.svg', hellogithub: 'hellogithub.svg',
  openrouter: 'openrouter.png', higgsfield: 'higgsfield.png', hn: 'hacker-news.svg',
  trendshift: 'trendshift.png', producthunt: 'producthunt.ico', devto: 'devto.webp',
  starhistory: 'star-history.png', wanted: 'wanted.png', jobkorea: 'jobkorea.ico', jumpit: 'jumpit.ico',
  yc: 'yc.ico',
  saramin: 'saramin.ico', wevity: 'wevity.ico', linkareer: 'linkareer.png',
  dacon: 'dacon.png', indiehackers: 'indie-hackers.png',
  devevent: 'devevent.ico', aifactory: 'aifactory.ico', allforyoung: 'allforyoung.png',
  'toss-tech': 'toss.png',
  'woowahan-tech': 'woowahan.ico',
  'naver-d2': 'naver-d2.png',
  'kakao-tech': 'kakao.ico',
  'daangn-tech': 'daangn.png',
  'line-engineering': 'line.png',
  'kakaopay-tech': 'kakaopay.png',
  'aws-korea-tech': 'aws.png',
  'samsung-tech': 'samsung.ico',
  'musinsa-tech': 'musinsa.png',
  'cloudflare-blog': 'cloudflare.png',
  'meta-engineering': 'meta.ico',
  'vercel-blog': 'vercel.ico',
  'stripe-blog': 'stripe.png',
  google: 'google.ico',
  'google-deepmind-blog': 'google-deepmind.png',
  'google-research-blog': 'google-research.png',
  'google-developers-blog': 'google-developers.png',
  'google-cloud-dev-blog': 'google-cloud.ico',
};

/** 아이콘을 찾지 못하면 Feed 이름의 첫 글자를 대신 그린다. */
export function FeedMark({ id, title }: { id: string; title: string }) {
  const [failed, setFailed] = useState<string>();
  const file = files[id] ?? files[id.split('-')[0]];
  if (!file || failed === file)
    return <span aria-hidden className="grid size-4.5 shrink-0 place-items-center rounded-xs bg-muted text-micro-uppercase text-foreground">{title.charAt(0)}</span>;
  return <img className={cn('size-4.5 shrink-0 rounded-xs object-contain', file === 'naver-d2.png' && 'dark:invert')} src={`/library/logos/${file}`} alt="" onError={() => setFailed(file)} />;
}

/** 원문에 딸린 이미지와 별개인 장식이다. 창 크기가 바뀌어도 같은 Feed는 같은 풍경을 쓴다. */
export function Landscape({ feedId }: { feedId: string }) {
  const variant = Array.from(feedId).reduce((hash, char) => (hash * 31 + char.charCodeAt(0)) % 4, 3);
  return <div aria-hidden className="library-landscape"
    style={{ backgroundImage: `var(--sky-${variant})` }} />;
}
