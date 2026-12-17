import { formatMin } from '@/core';
import type { ServiceMin } from '@/contract/types';

// S1의 같은 함수는 그 폴더 안에서만 쓰기로 되어 있어 필요한 것만 여기에 둔다.

/** 화면에 쓰는 시각. 자정을 넘기면 '다음 날 00:09' */
export function timeText(min: ServiceMin): string {
  const { text, nextDay } = formatMin(min);
  return nextDay ? `다음 날 ${text}` : text;
}

/** 이 자리에서 일어날 시각이 나온 과정 (명세 S4의 3번) */
export const formulaText = (lastMin: ServiceMin, walkMin: number, bufferMin: number): string =>
  `막차 ${timeText(lastMin)} − 도보 ${walkMin}분 − 여유 ${bufferMin}분`;
