import { formatMin } from '@/core';
import type { ServiceMin } from '@/contract/types';

/** 화면에 쓰는 시각. 자정을 넘기면 '다음 날 00:08' */
export function timeText(min: ServiceMin): string {
  const { text, nextDay } = formatMin(min);
  return nextDay ? `다음 날 ${text}` : text;
}

/** 마지막 글자의 받침 번호. 0은 받침 없음, 8은 ㄹ */
const finalConsonant = (word: string): number => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 ? code % 28 : 0;
};

/** 강남이, 건대입구가 */
export const withSubject = (word: string): string => `${word}${finalConsonant(word) ? '이' : '가'}`;

/** 수원으로, 대화로 */
export const withToward = (word: string): string =>
  `${word}${[0, 8].includes(finalConsonant(word)) ? '로' : '으로'}`;
