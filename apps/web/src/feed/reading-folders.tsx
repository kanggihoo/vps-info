/** 읽을거리 사이드바의 접이식 구역. 순위의 Feed Group과 달리 각 Feed를 개별 링크로 유지한다(ADR-0021). */
import { ChevronRight } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { UnreadBadge } from './feed-count-badge.tsx';
import { rowFeeds, sumUnread, type SidebarRow } from './feed-group.ts';

const folders = [
  { id: 'news', title: '소식', expanded: true, feeds: [] },
  { id: 'research', title: 'AI · 연구', expanded: false, feeds: [
    'hf-papers-weekly', 'higgsfield-blogs', 'google-deepmind-blog', 'google-ai-blog', 'google-research-blog',
  ] },
  { id: 'domestic', title: '국내 기술 블로그', expanded: false, feeds: [
    'toss-tech', 'woowahan-tech', 'naver-d2', 'kakao-tech', 'daangn-tech', 'line-engineering',
    'kakaopay-tech', 'aws-korea-tech', 'samsung-tech', 'musinsa-tech',
  ] },
  { id: 'global', title: '해외 기술 블로그', expanded: false, feeds: [
    'claude-dev-blog', 'google-developers-blog', 'google-cloud-dev-blog',
    'cloudflare-blog', 'meta-engineering', 'vercel-blog', 'stripe-blog',
  ] },
];

const folderByFeed = new Map(folders.flatMap(({ id, feeds }) => feeds.map((feed) => [feed, id] as const)));

type FolderProps = {
  rows: SidebarRow[];
  selectedFeedId?: string;
  children: (rows: SidebarRow[]) => ReactNode;
};

function groupRows(rows: SidebarRow[]) {
  const groups = new Map<string, SidebarRow[]>();
  for (const row of rows) {
    const id = folderByFeed.get(rowFeeds(row)[0].id) ?? 'news';
    const items = groups.get(id) ?? [];
    items.push(row);
    groups.set(id, items);
  }
  return groups;
}

/** 저장된 전체 순서와 구역을 나눈 표시 순서가 다를 때도 첫 화면과 사이드바가 같은 Feed를 가리킨다. */
export function firstReadingRow(rows: SidebarRow[]): SidebarRow | undefined {
  const groups = groupRows(rows);
  for (const folder of folders) {
    const first = groups.get(folder.id)?.[0];
    if (first) return first;
  }
}

/** 같은 구역 안에서 기존 Feed 순서를 유지한다. 새로 추가한 Feed도 소식에서 바로 찾을 수 있다. */
export function ReadingFolders({ rows, selectedFeedId, children }: FolderProps) {
  const groups = groupRows(rows);
  return <div className="reading-folders">
    {folders.map((folder) => {
      const items = groups.get(folder.id);
      return items && <ReadingFolder key={folder.id} folder={folder} rows={items} initiallyOpen={folder.expanded && !folderByFeed.has(selectedFeedId ?? '')} selectedFeedId={selectedFeedId}>
        {children}
      </ReadingFolder>;
    })}
  </div>;
}

function ReadingFolder({ folder, rows, selectedFeedId, initiallyOpen, children }: FolderProps & { folder: typeof folders[number]; initiallyOpen: boolean }) {
  const region = useId();
  const feeds = rows.flatMap(rowFeeds);
  const selected = feeds.find((feed) => feed.id === selectedFeedId)?.id;
  const key = 'trendboda.reading.' + folder.id;
  const [expanded, setExpanded] = useState(() => {
    if (selected) return true;
    try {
      const saved = localStorage.getItem(key);
      return saved === null ? initiallyOpen : saved === 'open';
    } catch {
      return initiallyOpen;
    }
  });
  // 딥 링크와 뒤로 가기로 다른 Feed를 열 때는 저장한 기본값을 바꾸지 않고 위치를 보여 준다.
  const [previousSelection, setPreviousSelection] = useState(selected);
  if (selected !== previousSelection) {
    setPreviousSelection(selected);
    if (selected) setExpanded(true);
  }

  const toggle = () => {
    setExpanded(!expanded);
    try {
      localStorage.setItem(key, expanded ? 'closed' : 'open');
    } catch {
      // 저장소를 차단한 브라우저에서도 현재 화면에서는 접고 펼칠 수 있다.
      return;
    }
  };
  return <div className="reading-folder">
    <h3>
      <Button type="button" variant="ghost" className="reading-folder-toggle" data-navigation-item={'folder:' + folder.id}
        aria-expanded={expanded} aria-controls={region} onClick={toggle}>
        <ChevronRight className="size-4" strokeWidth={1.5} aria-hidden />
        <span>{folder.title}</span>
        <span className="reading-folder-size"><span className="sr-only">Feed </span>{rows.length}개</span>
        {!expanded && <UnreadBadge count={sumUnread(feeds)} />}
      </Button>
    </h3>
    <div id={region} hidden={!expanded}>{expanded && children(rows)}</div>
  </div>;
}
