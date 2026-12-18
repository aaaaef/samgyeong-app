// L1 전수 계산. 15역 중복조합 3,875가지 × 6곳 × 도보 0·6·10분 = 69,750건.
// 앱 계산, 비교에서 탈락한 계산(verify/), 원자료로 만든 정답지를 서로 대조한다.
import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import * as app from '../src/core';
import type { StationId, Timetable } from '../src/contract/types';
import * as other from '../verify/core';
import { BUFFER, HUBS, lastOf, ranking, STATIONS, type Blank, type Station } from './lib/oracle';

const table = JSON.parse(readFileSync('public/data/timetable.v1.json', 'utf8')) as Timetable;
const ids = STATIONS.map((s) => s[0]);

function combinations(size: number, from = 0): Station[][] {
  if (size === 0) return [[]];
  return ids.slice(from).flatMap((s, i) => combinations(size - 1, from + i).map((rest) => [s, ...rest]));
}
const groups = [1, 2, 3, 4].flatMap((n) => combinations(n));

function compare(source: Timetable, blanks: readonly Blank[]) {
  let checked = 0;
  const wrong: string[] = [];
  for (const walkMin of [0, 6, 10]) {
    for (const members of groups) {
      const input = { members: members as StationId[], walkMin, bufferMin: BUFFER };
      const answer = ranking(members, walkMin, blanks).map((r) => ({
        hub: r.hub,
        members: members.map((station, index) => {
          const lastMin = lastOf(r.hub, station, blanks);
          return { index, station, lastMin, leaveMin: lastMin === null ? null : lastMin - walkMin - BUFFER };
        }),
        groupLeaveMin: r.leave,
        groupLastMin: r.last,
        firstLeavers:
          r.last === null ? [] : members.flatMap((s, i) => (lastOf(r.hub, s, blanks) === r.last ? [i] : [])),
        missing: r.missing,
        rank: r.rank,
      }));
      const results = { app: app.rankHubs(input, source), verify: other.rankHubs(input, source) };
      for (const [i, want] of answer.entries()) {
        checked += 1;
        for (const [who, rows] of Object.entries(results)) {
          const got = rows[i]!;
          const same = (Object.keys(want) as (keyof typeof want)[]).every(
            (k) => JSON.stringify(got[k]) === JSON.stringify(want[k]),
          );
          if (!same) wrong.push(`${who} 도보 ${walkMin} ${members.join('+')} ${want.hub}`);
        }
      }
    }
  }
  return { checked, wrong };
}

test('L1 AC-28 69,750건에서 앱, 다른 계산, 원자료 정답이 모두 같다', () => {
  test.setTimeout(120_000);
  expect(groups).toHaveLength(3875);
  expect(compare(table, [])).toEqual({ checked: 69_750, wrong: [] });
});

test('L1 모르는 칸이 섞인 막차표에서도 69,750건이 모두 같다', () => {
  test.setTimeout(120_000);
  const blanks: Blank[] = [['konkuk', 'seohyeon'], ['hongdae', 'suwon'], ['hongdae', 'sau'], ['gangnam', 'daehwa']];
  const holed = structuredClone(table);
  for (const [hub, station] of blanks) holed.last[hub][station] = null;
  expect(compare(holed, blanks)).toEqual({ checked: 69_750, wrong: [] });
});

test('L1 대조가 틀린 값을 잡아낸다', () => {
  const bad = structuredClone(table);
  bad.last.konkuk.daehwa!.min += 1;
  const { wrong } = compare(bad, []);
  expect(wrong.some((w) => w.startsWith('app'))).toBe(true);
  expect(wrong.some((w) => w.startsWith('verify'))).toBe(true);
});

test('L1 종 상태와 시계가 2,880분 전체에서 같다', () => {
  const wrong: string[] = [];
  for (const [hub] of HUBS) {
    for (const walk of [0, 6, 10, 30]) {
      const last = lastOf(hub, 'sau')!;
      const leave = last - walk - BUFFER;
      for (let now = -600; now < 2280; now += 1) {
        // 정답은 조건문을 그대로 쓴다
        const want =
          now > last - walk ? 'late' : now >= leave ? 'now' : now >= leave - 10 ? 'soon' : 'before';
        // 다른 계산은 영업일 전(음수)을 받지 않는다. 앱은 before로 답해야 한다
        for (const [who, core] of Object.entries(now < 0 ? { app } : { app, other })) {
          if (core.bellState(leave, last, walk, now) !== want) wrong.push(`${who} ${hub} ${walk} ${now}`);
        }
      }
    }
  }
  expect(wrong).toEqual([]);
});
