import { ALTERNATIVES, type Alternative } from '@/contract/alternatives';
import type { CutRankRow } from '@/contract/data';
import {
  EVENT_FIRST_START,
  EVENT_LAST_START,
  EVENT_SAMPLE_MEMBERS,
  EVENT_SHOP_ID,
  EVENT_STEP_MIN,
  KONKUK_SOURCE_HUB,
} from '@/contract/konkuk';
import { BUFFER_MIN, findShop, HUBS, STATIONS } from '@/contract/places';
import type { HubId, MemberTime, ServiceMin, StationId, Timetable } from '@/contract/types';
import { formatMin, rankHubs } from '@/core';

// 세 화면이 함께 쓰는 순수 함수. 막차와 추천 계산은 core가 한다.

/** 화면에 쓰는 시각. 자정을 넘기면 '다음 날 00:08' */
export function timeText(min: ServiceMin): string {
  const { text, nextDay } = formatMin(min);
  return nextDay ? `다음 날 ${text}` : text;
}

/** '24:09' → 1449. 읽을 수 없는 값은 추정하지 않고 null */
export function parseLast(text: unknown): ServiceMin | null {
  const m = typeof text === 'string' ? /^(\d{2}):([0-5]\d)$/.exec(text) : null;
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

const hubOf = (sourceName: string) => HUBS.find((h) => h.sourceName === sourceName);
/** 자료의 '강남역'을 화면 이름 '강남'으로 */
export const sourceHubName = (sourceName: string): string => hubOf(sourceName)?.name ?? sourceName;

/** 리포트 한 행의 대표 귀가역. '영통·수원'처럼 둘일 수 있다 */
const stationsOf = (row: CutRankRow): StationId[] =>
  STATIONS.filter((s) => row.station.split('·').includes(s.name)).map((s) => s.id);

export function alternativesFor(row: CutRankRow): Alternative[] {
  const stations = stationsOf(row);
  return ALTERNATIVES.filter((a) => a.hub === hubOf(row.hub)?.id && stations.includes(a.station));
}

/** 이 화면에 나온 칸만 남긴 막차표. 쓰지 않은 칸의 조회일이 기준 안내에 섞이지 않게 한다 */
export function onlyCells(table: Timetable, used: { hub: HubId; station: StationId }[]): Timetable {
  const last = Object.fromEntries(
    HUBS.map(({ id: hub }) => [
      hub,
      Object.fromEntries(
        STATIONS.map(({ id: station }) => [
          station,
          used.some((u) => u.hub === hub && u.station === station) ? table.last[hub][station] : null,
        ]),
      ),
    ]),
  ) as Timetable['last'];
  return { ...table, last };
}

/** 막차표에 있는 조회일. 이른 날부터 */
export const queryDates = (table: Timetable): string[] =>
  [
    ...new Set(
      Object.values(table.last).flatMap((row) => Object.values(row).flatMap((c) => c?.queriedOn ?? [])),
    ),
  ].sort();

export const cellsOf = (rows: CutRankRow[]): { hub: HubId; station: StationId }[] =>
  rows.flatMap((row) => {
    const hub = hubOf(row.hub)?.id;
    return hub ? stationsOf(row).map((station) => ({ hub, station })) : [];
  });

/* ---- S6 ---- */

export const TOP_DIRECTIONS: readonly string[] = ['성남', '수원'];

export function summarizeSeoul(rows: CutRankRow[]) {
  const sum = (list: CutRankRow[]) => list.reduce((total, r) => total + r.ph, 0);
  const sorted = [...rows].sort((a, b) => b.ph - a.ph);
  const total = sum(rows);
  return {
    cut: sorted.filter((r) => r.ph > 0),
    /** 막차가 자정을 넘는 방향 */
    late: sorted.filter((r) => r.ph === 0),
    totalHours: Math.round(total),
    topShare: total > 0 ? Math.round((sum(rows.filter((r) => TOP_DIRECTIONS.includes(r.dir))) / total) * 100) : 0,
  };
}

/* ---- S7 ---- */

export const EVENT_SHOP = findShop(EVENT_SHOP_ID)!;

export const EVENT_STARTS: readonly ServiceMin[] = Array.from(
  { length: (EVENT_LAST_START - EVENT_FIRST_START) / EVENT_STEP_MIN + 1 },
  (_, i) => EVENT_FIRST_START + i * EVENT_STEP_MIN,
);

export const konkukRows = (rows: CutRankRow[]): CutRankRow[] =>
  rows.filter((r) => r.hub === KONKUK_SOURCE_HUB);

/** 예시 일행이 가게 A에서 나갈 시각. 편집 중인 일행은 쓰지 않는다 */
export const sampleMembers = (table: Timetable): MemberTime[] =>
  rankHubs(
    { members: [...EVENT_SAMPLE_MEMBERS], walkMin: EVENT_SHOP.walkMin, bufferMin: BUFFER_MIN },
    table,
  ).find((r) => r.hub === EVENT_SHOP.hub)!.members;

/** 가게 A에서 나갈 시각. compareEvent가 쓰는 식과 같은지 report.test.ts에서 대조한다 */
export const leaveFromShop = (lastMin: ServiceMin): ServiceMin =>
  lastMin - EVENT_SHOP.walkMin - BUFFER_MIN;
