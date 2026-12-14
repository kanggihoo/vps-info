/** 사용자가 정한 일정은 원문 마감일과 별도로 이 브라우저에만 남긴다. */
import { useMemo, useSyncExternalStore } from 'react';

const KEY = 'trendboda.job-plans.v1';
const CHANGE = 'trendboda:job-plans';

type Plan = { day: string; label: string };
function snapshot() {
  try { return localStorage.getItem(KEY); }
  catch { return null; }
}

function parse(raw: string | null) {
  const plans = new Map<number, Plan>();
  if (!raw) return plans;
  try {
    const data: unknown = JSON.parse(raw);
    if (Array.isArray(data)) {
      for (const item of data) {
        if (!Array.isArray(item)) continue;
        const [id, plan] = item;
        if (Number.isSafeInteger(id) && typeof plan?.day === 'string' && /^\d{4}-\d\d-\d\d$/.test(plan.day) && typeof plan.label === 'string')
          plans.set(id, { day: plan.day, label: plan.label });
      }
    }
  } catch { console.warn('저장된 모집 일정을 읽지 못했습니다.'); }
  return plans;
}

function subscribe(notify: () => void) {
  window.addEventListener(CHANGE, notify);
  window.addEventListener('storage', notify);
  return () => {
    window.removeEventListener(CHANGE, notify);
    window.removeEventListener('storage', notify);
  };
}

/** 달력과 상세가 같은 일정을 표시하고 다른 탭에서 수정한 값도 다시 읽는다. */
export function usePlans() {
  const raw = useSyncExternalStore(subscribe, snapshot);
  return useMemo(() => parse(raw), [raw]);
}

/** 공고 하나의 일정만 변경한다. 저장 실패는 호출한 양식에 표시한다. */
export function savePlan(entryId: number, plan?: Plan) {
  const plans = parse(localStorage.getItem(KEY));
  if (plan) plans.set(entryId, plan);
  else plans.delete(entryId);
  localStorage.setItem(KEY, JSON.stringify([...plans]));
  window.dispatchEvent(new Event(CHANGE));
}
