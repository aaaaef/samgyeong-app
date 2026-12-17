import { BUFFER_MIN, type Shop } from '@/contract/places';
import type { HubResult, MemberTime, StationId, Timetable } from '@/contract/types';
import { rankHubs } from '@/core';

/** 가게의 도보로 계산한 이 자리의 시각. 일행이 없으면 null */
export function seatTimes(
  shop: Shop,
  members: readonly StationId[],
  table: Timetable,
): HubResult | null {
  if (members.length === 0) return null;
  const input = { members: [...members], walkMin: shop.walkMin, bufferMin: BUFFER_MIN };
  return rankHubs(input, table).find((r) => r.hub === shop.hub)!;
}

/** 사람별 시각을 역별로 묶고 먼저 일어나는 순서로 놓는다. 막차를 모르는 역은 맨 뒤다 */
export function seatRows(members: readonly MemberTime[]): MemberTime[] {
  const late = (m: MemberTime) => m.leaveMin ?? Infinity;
  return members
    .filter((m, i) => members.findIndex((o) => o.station === m.station) === i)
    .sort((a, b) => (late(a) === late(b) ? a.index - b.index : late(a) - late(b)));
}
