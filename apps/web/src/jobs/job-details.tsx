/** 모집 공고의 실제 정보와 개인 목표일 편집. */
import { useState } from 'react';
import { ArrowUpRight, CalendarCheck } from 'lucide-react';
import type { EntryView } from '@trendboda/api-types';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { EntryTags } from '@/entry/entry-meta';
import { getTodayInKorea } from '@/entry/job-deadline';
import { readString } from '@/lib/read-entry-value';
import { describeEventPeriod, isContest, jobDeadline } from './job-dates.ts';
import { savePlan, usePlans } from './plans.ts';

/** 읽기 도구로 원문을 가져와 마감이 보완되면 이 칸에도 반영된다. */
export function JobDetails({ entry }: { entry: EntryView }) {
  const plan = usePlans().get(entry.id);
  const [failed, setFailed] = useState(false);
  const deadline = jobDeadline(entry);
  const period = describeEventPeriod(entry);
  const contest = isContest(entry);
  const today = getTodayInKorea();
  const facts = [
    [contest ? '주최' : '기업', entry.author],
    ['대회 기간', period],
    ...(entry.feedId === 'dacon-competitions' ? [] : [
      ['접수 시작', readString(entry.extra, 'startDate')],
      ['마감', deadline ? new Intl.DateTimeFormat('ko-KR', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' }).format(new Date(deadline)) : (entry.extra?.alwaysOpen === true ? '상시' : '마감일 미정')],
    ]),
    ['근무지', readString(entry.extra, 'location')],
    ['경력', readString(entry.extra, 'career')],
    ['상금', readString(entry.extra, 'prize')],
  ];
  function save(values?: FormData) {
    try {
      if (values) {
        const label = values.get('label');
        const day = values.get('day');
        if (typeof label !== 'string' || typeof day !== 'string') throw new Error('일정을 확인하세요.');
        savePlan(entry.id, { label: label.trim() || '지원 일정', day });
      } else savePlan(entry.id);
      setFailed(false);
    } catch { setFailed(true); }
  }
  return <>
    <dl className="job-facts my-4 grid grid-cols-[86px_1fr] gap-x-3 gap-y-3 border-y py-4 text-body-sm">
      {facts.map(([name, value]) => value && <div key={name} className="contents"><dt className="text-muted-foreground">{name}</dt><dd className="break-words">{value}</dd></div>)}
    </dl>
    <EntryTags entry={entry} />
    <Button asChild className="my-6"><a href={entry.url} target="_blank" rel="noopener noreferrer">공고 열기<ArrowUpRight /></a></Button>
    <form key={JSON.stringify(plan) ?? 'new'} className="rounded-lg border bg-card p-4" onSubmit={(event) => { event.preventDefault(); save(new FormData(event.currentTarget)); }}>
      <h3 className="flex items-center gap-2 text-entry-title"><CalendarCheck className="size-4 text-brand-ink" />내 일정</h3>
      <div className="my-3 flex flex-wrap gap-2">
        <Input className="min-w-0 flex-[1_0_130px] bg-background" aria-label="일정 이름" name="label" maxLength={32} required defaultValue={plan?.label ?? (contest ? '작품 제출' : '지원서 제출')} />
        <Input type="date" name="day" aria-label="목표일" required className="min-w-0 flex-[1_0_145px] bg-background" max="9999-12-31" defaultValue={plan?.day ?? (deadline >= today ? deadline : today)} />
        <Button type="submit">{plan ? '수정' : '저장'}</Button>
      </div>
      {failed && <p role="alert" className="text-caption text-destructive">저장하지 못했습니다. 브라우저 저장 권한을 확인하세요.</p>}
      <div className="flex flex-wrap items-center justify-between text-caption text-muted-foreground">
        {plan ? <><span>{plan.day} · 이 브라우저에 저장됨</span><Button type="button" variant="ghost" onClick={() => save()}>일정 삭제</Button></> : '목표일은 이 브라우저에 저장됩니다.'}
      </div>
    </form>
  </>;
}
