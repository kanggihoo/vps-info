/** 목록 칸 맨 위에 고정하는 머리(DESIGN.md의 목록 머리). 첫 줄은 제목과 조작, 둘째 줄은 상태, 그 아래는 필터나 안내다. 모든 Feed View가 같은 틀을 쓴다. */
import type { ReactNode } from 'react';

type ListHeaderProps = { title: string; status?: ReactNode; actions?: ReactNode; children?: ReactNode };

export function ListHeader({ title, status, actions, children }: ListHeaderProps) {
  return (
    <header className="shrink-0 border-b py-3 pr-4 pl-5">
      <div className="flex min-h-8 flex-wrap items-center gap-2">
        {/* 오른쪽 조작이 함께 들어가지 않으면 제목을 줄이지 않고 조작을 다음 줄로 내린다. */}
        <h2 className="max-w-full shrink-0 grow basis-auto text-app-title text-foreground">{title}</h2>
        {actions}
      </div>
      {status && <p className="mt-1 text-caption text-muted-foreground">{status}</p>}
      {children}
    </header>
  );
}
