import { hubName, stationName } from '@/contract/places';
import type { HubId, ServiceMin, StationId } from '@/contract/types';
import { formatMin } from '@/core';

/** 화면에 쓰는 시각. 자정을 넘기면 '다음 날 00:08' */
export function timeText(min: ServiceMin): string {
  const { text, nextDay } = formatMin(min);
  return nextDay ? `다음 날 ${text}` : text;
}

/** 마지막 글자에 받침이 있는가 */
const closed = (word: string): boolean => {
  const code = word.charCodeAt(word.length - 1) - 0xac00;
  return code >= 0 && code <= 11171 && code % 28 !== 0;
};

/** 대화는, 수원은 */
export const withTopic = (word: string): string => `${word}${closed(word) ? '은' : '는'}`;

/** 종까지 남은 시간. 72 → '1시간 12분' */
export function durationText(min: number): string {
  const hours = Math.floor(min / 60);
  const rest = min % 60;
  return [hours > 0 && `${hours}시간`, (rest > 0 || hours === 0) && `${rest}분`]
    .filter(Boolean)
    .join(' ');
}

/** 실제 순간을 한국 시간으로 쓴다. '12월 19일 06:00' */
export function instantText(ms: number): string {
  const iso = new Date(ms + 9 * 3_600_000).toISOString();
  return `${Number(iso.slice(5, 7))}월 ${Number(iso.slice(8, 10))}일 ${iso.slice(11, 16)}`;
}

/** 시각을 아는 사람 한 명 */
export interface Timed {
  station: StationId;
  lastMin: ServiceMin;
  leaveMin: ServiceMin;
}

/** 귀가역이 같은 사람은 시각도 같으므로 한 줄로 묶는다 */
export interface Person extends Timed {
  /** '서현행', 같은 역이 둘이면 '수원행 2명' */
  label: string;
}

/** 인정 종이 이른 순서. 시각이 같으면 고른 순서 */
export function peopleOf(members: readonly Timed[]): Person[] {
  return members
    .filter((m, i) => members.findIndex((o) => o.station === m.station) === i)
    .map(({ station, lastMin, leaveMin }) => {
      const n = members.filter((m) => m.station === station).length;
      return { station, lastMin, leaveMin, label: `${stationName(station)}행${n > 1 ? ` ${n}명` : ''}` };
    })
    .sort((a, b) => a.leaveMin - b.leaveMin);
}

/** 명세 S2의 공유 글. 링크가 없으면 마지막 줄을 뺀다 */
export function shareText(hub: HubId, members: readonly Timed[], link: string | null): string {
  return [
    `[삼경] ${hubName(hub)}에서 만나요`,
    ...peopleOf(members).map((p) => `${timeText(p.leaveMin)} ${p.label} (막차 ${timeText(p.lastMin)})`),
    '평일 지하철 막차 기준',
    ...(link ? [link] : []),
  ].join('\n');
}
