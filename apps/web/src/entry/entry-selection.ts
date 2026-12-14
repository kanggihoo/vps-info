/** 가운데 목록에서 Entry를 골라 오른쪽에 펼칠 때 목록이 넘겨주는 것(ADR-0011). */
import type { EntryView, RankedEntryView } from '@trendboda/api-types';

/** 순위표에서 고른 Entry의 순위 정보. 펼친 화면의 순위 줄, 수치 표, 위치(`3 / 100`)에 쓴다. */
export type RankSelection = {
  rankedEntry: RankedEntryView;
  /** 비교 기준을 부르는 이름. 수치 표의 열 이름이다(ADR-0022). */
  baselineName: '지난번' | '직전';
  /** 화면에 보이는 줄 가운데 몇 번째인지(1부터). 필터에 걸려 보이지 않으면 비운다. */
  position?: { index: number; total: number };
};

/** 목록이 이미 가진 Entry를 넘겨 펼친 화면이 다시 조회하지 않게 한다. 화면 주소로 바로 연 경우에는 없다. */
export type EntrySelection = {
  entry: EntryView;
  /** 현재 불러온 목록 안에서 고른 글의 위치. */
  position?: { index: number; total: number };
  /** Ranked Feed 순위표에서 골랐을 때만 있다. 빠진 Entry에는 없다. */
  rank?: RankSelection;
};

/** 가운데 목록(타임라인, 순위표, Bookmark 목록)이 공통으로 받는 선택 관련 값. */
export type EntrySelectionProps = {
  /** 지금 오른쪽에 펼친 Entry. */
  selectedEntryId: number | undefined;
  /** Entry를 펼친 화면의 해시. 줄 링크의 주소가 된다. */
  makeEntryHref: (entryId: number) => string;
  /** 줄을 눌러 Entry를 펼칠 때 부른다. */
  onSelectEntry: (selection: EntrySelection) => void;
};

/** 순위 화면이 더 받는 값. */
export type RankSelectionProps = EntrySelectionProps & {
  /** 펼친 Entry의 순위 정보가 정해지거나 바뀌었을 때 부른다. 주소로 바로 열었거나, 새 순위표를 받았거나, 정렬을 바꾼 경우다. */
  onResolveSelection: (selection: EntrySelection) => void;
};
