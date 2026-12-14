/** 본문 글자 크기와 행간은 Feed를 옮겨도 유지한다. */
import { Minus, Plus } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTitle, DialogTrigger, DialogDescription } from '@/components/ui/dialog';

function Setting({ name, label, initial, min, max, step }: {
  name: string; label: string; initial: number; min: number; max: number; step: number;
}) {
  const [value, setValue] = useState(() => Number(document.documentElement.style.getPropertyValue(name).replace('px', '')) || initial);
  const adjust = (delta: number) => {
    const next = Math.round((value + delta) * 100) / 100;
    document.documentElement.style.setProperty(name, String(next) + (step === 1 ? 'px' : ''));
    setValue(next);
  };
  return <div className="flex items-center gap-2">
    <span className="flex-1">{label}</span>
    <Button size="icon" variant="ghost" aria-label={label + ' 줄이기'} disabled={value <= min} onClick={() => adjust(-step)}><Minus /></Button>
    <output className="w-14 text-center font-mono text-brand-ink">{value}{step === 1 && 'px'}</output>
    <Button size="icon" variant="ghost" aria-label={label + ' 늘리기'} disabled={value >= max} onClick={() => adjust(step)}><Plus /></Button>
  </div>;
}

/** 읽기 설정은 현재 탭에만 적용한다. */
export function ReadingFormat() {
  return <Dialog>
    <DialogTrigger asChild>
      <Button variant="ghost" size="icon" aria-label="읽기 설정"><span aria-hidden className="reader-aa">Aa</span></Button>
    </DialogTrigger>
    <DialogContent className="max-w-xs">
      <DialogTitle>읽기 설정</DialogTitle>
      <DialogDescription>이 탭에서 읽는 글에 적용됩니다.</DialogDescription>
      <Setting name="--reader-size" label="글자 크기" initial={18} min={14} max={25} step={1} />
      <Setting name="--reader-leading" label="줄 간격" initial={1.85} min={1.45} max={2.35} step={0.1} />
    </DialogContent>
  </Dialog>;
}
