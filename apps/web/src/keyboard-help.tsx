/** `?`로 여는 단축키 목록(docs/guides/keyboard-navigation.md). 키를 바꾸면 그 문서와 함께 고친다. */
import { useRef } from 'react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';

const SHORTCUTS: { keys: string[]; action: string }[] = [
  { keys: ['J', 'K'], action: '다음·이전 Entry 열기' },
  { keys: ['↑', '↓'], action: '목록에서 이동' },
  { keys: ['←', '→'], action: '옆 카드나 칸으로 이동' },
  { keys: ['Enter'], action: '열기' },
  { keys: ['Esc'], action: '펼친 Entry 닫기' },
  { keys: ['1', '2', '3'], action: 'Feed 목록 · Entry 목록 · 펼친 Entry로 이동' },
  { keys: ['Shift', '1–4'], action: '읽을거리 · 순위 · 모집 · Bookmark' },
  { keys: ['B'], action: 'Bookmark' },
  { keys: ['R'], action: '원문 읽기' },
  { keys: ['C'], action: '복사' },
  { keys: ['T'], action: '번역' },
  { keys: ['D'], action: '대화' },
  { keys: ['O'], action: '원문 열기' },
];

export function KeyboardHelp({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  /** 열기 전에 포커스가 있던 곳. 여는 버튼이 따로 없을 때도(`?` 키) 닫으면 그리로 돌아간다. */
  const previousFocusRef = useRef<Element | null>(null);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[calc(100dvh-4rem)] overflow-y-auto rounded-lg"
        onOpenAutoFocus={() => { previousFocusRef.current = document.activeElement; }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
          if (previousFocusRef.current instanceof HTMLElement) previousFocusRef.current.focus();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-entry-title">키보드</DialogTitle>
          <DialogDescription className="text-caption">목록이나 펼친 Entry에 포커스가 있을 때 동작합니다.</DialogDescription>
        </DialogHeader>
        <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-2 text-body-sm">
          {SHORTCUTS.map(({ keys, action }) => (
            <div key={action} className="contents">
              <dt className="flex gap-1">{keys.map((key) => <Kbd key={key}>{key}</Kbd>)}</dt>
              <dd className="text-muted-foreground">{action}</dd>
            </div>
          ))}
        </dl>
      </DialogContent>
    </Dialog>
  );
}
