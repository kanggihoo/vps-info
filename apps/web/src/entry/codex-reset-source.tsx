/** 미리보기에서도 공지를 직접 열 수 있게 발신자와 외부 링크를 본문에 둔다. */
import { ExternalLink } from 'lucide-react';

/** X 글의 주소는 기존 원문 열기와 같다. 글에 포함된 외부 링크는 별개로 표시한다. */
export function CodexResetSource({ url, links }: { url: string; links: { href: string; label: string }[] }) {
  const style = 'inline-flex min-h-11 min-w-0 break-words items-center gap-1 text-foreground underline decoration-border underline-offset-4 hover:text-brand-ink';
  return <div className="flex flex-wrap items-center gap-x-4 text-body-sm">
    <span className="text-muted-foreground">Tibo (@thsottiaux)</span>
    <a className={style} href={url} target="_blank" rel="noopener noreferrer">X 원문 보기<ExternalLink size={15} /></a>
    {links.map(({ href, label }) => <a key={href} className={style} href={href} target="_blank" rel="noopener noreferrer">
      첨부 링크 · {label}<ExternalLink size={15} />
    </a>)}
  </div>;
}
