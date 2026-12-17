// 명세 4번 C1~C6과 '정답 예시'. 구현이 아니라 명세에서 옮긴 값이다.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { KONKUK_DIRECTIONS } from '@/contract/konkuk';
import { HUBS, STATIONS } from '@/contract/places';
import type { HubId, HubResult, MemberTime, StationId, Timetable } from '@/contract/types';
import {
  bellState,
  compareEvent,
  explainChange,
  formatMin,
  minutesSince,
  rankHubs,
  serviceClock,
} from '@/core';

const json = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));
const table: Timetable = json('../../public/data/timetable.v1.json');
const cutRank: { hub: string; dir: string; last: string }[] = json(
  '../../public/data/cut_rank.v1.json',
);

const hm = (text: string) => Number(text.slice(0, 2)) * 60 + Number(text.slice(3));
const rank = (members: StationId[], walkMin = 5, t = table) =>
  rankHubs({ members, walkMin, bufferMin: 15 }, t);
const at = (results: HubResult[], hub: HubId) => results.find((r) => r.hub === hub)!;
const blank = (hub: HubId, ...stations: StationId[]): Timetable => {
  const copy = structuredClone(table);
  for (const s of stations) copy.last[hub][s] = null;
  return copy;
};

const PAIR: StationId[] = ['daehwa', 'bupyeong'];
const TRIO: StationId[] = ['daehwa', 'bupyeong', 'seohyeon'];

describe('AC-01 정답 예시', () => {
  const rows = (members: StationId[]) =>
    rank(members).map((r) => [r.hub, r.rank, r.groupLeaveMin, r.groupLastMin]);

  it('AC-01 대화·부평', () => {
    expect(rows(PAIR)).toEqual([
      ['hongdae', 1, hm('23:30'), hm('23:50')],
      ['euljiro3ga', 2, hm('23:18'), hm('23:38')],
      ['jongno3ga', 3, hm('23:14'), hm('23:34')],
      ['konkuk', 4, hm('23:08'), hm('23:28')],
      ['gangnam', 5, hm('23:05'), hm('23:25')],
      ['seongsu', 5, hm('23:05'), hm('23:25')],
    ]);
  });

  it('AC-01 대화·부평·서현. 공동 2위 다음은 4위다', () => {
    expect(rows(TRIO)).toEqual([
      ['konkuk', 1, hm('23:08'), hm('23:28')],
      ['gangnam', 2, hm('23:05'), hm('23:25')],
      ['seongsu', 2, hm('23:05'), hm('23:25')],
      ['euljiro3ga', 4, hm('23:02'), hm('23:22')],
      ['jongno3ga', 5, hm('22:54'), hm('23:14')],
      ['hongdae', 6, hm('22:53'), hm('23:13')],
    ]);
  });

  it('AC-01 1위가 바뀐 이유는 서현행과 15분이다', () => {
    expect(explainChange(rank(PAIR), rank(TRIO))).toEqual({
      from: 'hongdae',
      to: 'konkuk',
      station: 'seohyeon',
      fromLastMin: 1393,
      gainMin: 15,
    });
  });

  it.each([
    [6, ['23:07', '23:10', '23:10']],
    [10, ['23:03', '23:06', '23:06']],
  ])('AC-01 건대입구 도보 %i분의 사람별 인정 종', (walk, leaves) => {
    expect(at(rank(TRIO, walk), 'konkuk').members.map((m) => m.leaveMin)).toEqual(leaves.map(hm));
  });

  it('AC-01 수원·대화·부평은 홍대입구가 성수보다 26분 길다', () => {
    const r = rank(['suwon', 'daehwa', 'bupyeong']);
    expect(at(r, 'hongdae').groupLastMin).toBe(hm('23:20'));
    expect(at(r, 'seongsu').groupLastMin).toBe(hm('22:54'));
    expect(at(r, 'hongdae').groupLeaveMin! - at(r, 'seongsu').groupLeaveMin!).toBe(26);
  });

  it('AC-01 홍대입구에서 사우, 도보 6분. 자정을 넘는 막차', () => {
    expect(at(rank(['sau'], 6), 'hongdae').members).toEqual([
      { index: 0, station: 'sau', lastMin: 1448, leaveMin: 1427 },
    ]);
  });
});

describe('C1 rankHubs', () => {
  it('막차를 모르는 사람이 있으면 순위가 없고 맨 뒤로 간다', () => {
    const r = rank(PAIR, 5, blank('hongdae', 'daehwa'));
    expect(r).toHaveLength(6);
    expect(r[0]).toMatchObject({ hub: 'euljiro3ga', rank: 1 });
    expect(r[5]).toEqual({
      hub: 'hongdae',
      members: [
        { index: 0, station: 'daehwa', lastMin: null, leaveMin: null },
        { index: 1, station: 'bupyeong', lastMin: 1438, leaveMin: 1418 },
      ],
      groupLeaveMin: null,
      groupLastMin: null,
      firstLeavers: [],
      missing: ['daehwa'],
      rank: null,
    });
  });

  it('모르는 역은 같은 역이 여러 명이어도 한 번만 적는다', () => {
    const r = rank(['daehwa', 'daehwa', 'bupyeong'], 5, blank('konkuk', 'daehwa'));
    expect(at(r, 'konkuk').missing).toEqual(['daehwa']);
  });

  it('순위 없는 동네가 여럿이면 번화가 표 순서다', () => {
    const t = blank('seongsu', 'daehwa');
    t.last.hongdae.daehwa = null;
    t.last.gangnam.daehwa = null;
    const r = rank(['daehwa'], 5, t);
    expect(r.slice(3).map((x) => [x.hub, x.rank])).toEqual([
      ['hongdae', null],
      ['gangnam', null],
      ['seongsu', null],
    ]);
  });

  it.each<[string, StationId[], number, number]>([
    ['0명', [], 5, 15],
    ['5명', ['suwon', 'suwon', 'suwon', 'suwon', 'suwon'], 5, 15],
    ['도보 -1', ['suwon'], -1, 15],
    ['도보 31', ['suwon'], 31, 15],
    ['도보 소수', ['suwon'], 5.5, 15],
    ['도보 NaN', ['suwon'], NaN, 15],
    ['여유 소수', ['suwon'], 5, 1.5],
  ])('잘못된 입력은 RangeError: %s', (_name, members, walkMin, bufferMin) => {
    expect(() => rankHubs({ members, walkMin, bufferMin }, table)).toThrow(RangeError);
  });

  it.each([0, 30])('도보 %i분은 쓸 수 있다', (walk) => {
    expect(at(rank(['suwon'], walk), 'hongdae').groupLeaveMin).toBe(hm('23:20') - walk - 15);
  });

  it('입력을 바꾸지 않는다', () => {
    const members: StationId[] = ['seohyeon', 'daehwa'];
    const before = JSON.stringify(table);
    rank(members);
    expect(members).toEqual(['seohyeon', 'daehwa']);
    expect(JSON.stringify(table)).toBe(before);
  });
});

describe('C2 explainChange', () => {
  it('1위가 같으면 null', () => {
    expect(explainChange(rank(PAIR), rank(PAIR, 10))).toBeNull();
  });

  it('어느 쪽이든 순위 있는 동네가 없으면 null', () => {
    const none = structuredClone(table);
    for (const h of HUBS) none.last[h.id].daehwa = null;
    expect(explainChange(rank(PAIR, 5, none), rank(TRIO))).toBeNull();
    expect(explainChange(rank(PAIR), rank(TRIO, 5, none))).toBeNull();
  });

  it('이전 1위가 새 결과에서 순위 없음이면 null', () => {
    expect(explainChange(rank(PAIR), rank(TRIO, 5, blank('hongdae', 'seohyeon')))).toBeNull();
  });

  it('새 결과에서 두 동네가 공동 1위라 차이가 0이면 null', () => {
    const cell = (min: number) => ({ min, queriedOn: '2026-12-04' });
    const first = structuredClone(table);
    for (const h of HUBS) first.last[h.id].daehwa = cell(1300);
    first.last.seongsu.daehwa = cell(1400);
    // 강남이 성수와 같아지면 표 순서가 빠른 강남이 첫 번째 항목이 된다
    const tied = structuredClone(first);
    tied.last.gangnam.daehwa = cell(1400);

    const prev = rank(['daehwa'], 5, first);
    const next = rank(['daehwa'], 5, tied);
    expect([prev[0]!.hub, next[0]!.hub]).toEqual(['seongsu', 'gangnam']);
    expect(explainChange(prev, next)).toBeNull();
  });
});

describe('C3 bellState', () => {
  // 막차 23:28, 도보 6분, 인정 종 23:07
  const state = (now: string) => bellState(hm('23:07'), hm('23:28'), 6, hm(now));
  it.each([
    ['22:56', 'before'],
    ['22:57', 'soon'],
    ['23:06', 'soon'],
    ['23:07', 'now'],
    ['23:22', 'now'],
    ['23:23', 'late'],
    ['24:01', 'late'],
  ])('%s은 %s', (now, expected) => {
    expect(state(now)).toBe(expected);
  });
  it('영업일 전에 연 통행첩은 현재 분이 음수이고 before', () => {
    const nowMin = minutesSince('2026-12-18', new Date('2026-12-17T18:40:00+09:00'));
    expect(nowMin).toBe(-320);
    expect(bellState(hm('23:07'), hm('23:28'), 6, nowMin)).toBe('before');
  });
});

describe('C4 시계. 기기 시간대와 상관없이 한국 시간이다', () => {
  it.each([
    ['2026-12-18T18:40:00+09:00', '2026-12-18', 1120],
    ['2026-12-18T23:59:59+09:00', '2026-12-18', 1439],
    ['2026-12-19T00:00:00+09:00', '2026-12-18', 1440],
    ['2026-12-19T00:01:00+09:00', '2026-12-18', 1441],
    ['2026-12-19T03:59:59+09:00', '2026-12-18', 1679],
    ['2026-12-19T04:00:00+09:00', '2026-12-19', 240],
    ['2027-01-01T01:30:00+09:00', '2026-12-31', 1530],
  ])('serviceClock %s', (now, serviceDate, nowMin) => {
    expect(serviceClock(new Date(now))).toEqual({ serviceDate, nowMin });
  });

  it('minutesSince는 영업일이 지나도 이어서 센다', () => {
    const since = (now: string) => minutesSince('2026-12-18', new Date(now));
    expect(since('2026-12-18T23:07:59+09:00')).toBe(1387);
    expect(since('2026-12-19T00:01:00+09:00')).toBe(1441);
    expect(since('2026-12-19T23:07:00+09:00')).toBe(1387 + 1440);
  });
});

describe('C5 formatMin', () => {
  it.each([
    [1430, '23:50', false],
    [1448, '00:08', true],
    [1439, '23:59', false],
    [1440, '00:00', true],
    [245, '04:05', false],
  ])('%i', (min, text, nextDay) => {
    expect(formatMin(min)).toEqual({ text, nextDay });
  });

  it('정수가 아니면 RangeError', () => {
    expect(() => formatMin(1430.5)).toThrow(RangeError);
    expect(() => formatMin(NaN)).toThrow(RangeError);
  });
});

describe('AC-27 C6 compareEvent', () => {
  const directions: { dir: string; lastMin: number | null }[] = cutRank
    .filter((r) => r.hub === '건대')
    .map((r) => ({ dir: r.dir, lastMin: hm(r.last) }));
  const members = () => at(rank(TRIO, 6), 'konkuk').members;
  const compare = (start: string, d = directions, m: MemberTime[] = members()) =>
    compareEvent(hm(start), d, m);

  it.each<[string, string, string[], number[]]>([
    ['23:00', '23:20', ['의정부', '하남'], []],
    ['22:50', '23:10', ['성남', '의정부', '인천 부평', '하남'], [1, 2]],
    ['22:40', '23:00', KONKUK_DIRECTIONS.filter((d) => d !== '수원'), [0, 1, 2]],
    ['22:20', '22:40', [...KONKUK_DIRECTIONS], [0, 1, 2]],
  ])('AC-26 %s 시작. 종료 시각에 출발하는 사람도 참여한다', (start, end, dirs, indices) => {
    const { status, selected } = compare(start);
    expect(status).toBe('ok');
    expect(selected).toMatchObject({ startMin: hm(start), endMin: hm(end) });
    expect([...selected.eligibleDirections].sort()).toEqual([...dirs].sort());
    expect(selected.eligibleMemberIndices).toEqual(indices);
  });

  it('AC-27 추천보다 늦은 후보는 모두 6방향 미만이고 추천은 선택에 따라 바뀌지 않는다', () => {
    const counts: [number, number][] = [];
    for (let start = 1260; start <= 1410; start += 10) {
      const r = compareEvent(start, directions, members());
      expect(r.recommended).toMatchObject({ startMin: hm('22:40'), endMin: hm('23:00') });
      expect(r.problemDirections).toEqual([]);
      counts.push([start, r.selected.eligibleDirections.length]);
    }
    expect(counts).toHaveLength(16);
    expect(counts.filter(([, n]) => n >= 6).at(-1)).toEqual([hm('22:40'), 6]);
    expect(counts.find(([s]) => s === hm('22:50'))).toEqual([hm('22:50'), 4]);
  });

  it('AC-27 예시 일행의 막차를 몰라도 추천은 같고 그 사람만 세지 않는다', () => {
    const unknown = members().map((m) =>
      m.index === 1 ? { ...m, lastMin: null, leaveMin: null } : m,
    );
    const r = compare('22:40', directions, unknown);
    expect(r.status).toBe('ok');
    expect(r.selected.eligibleMemberIndices).toEqual([0, 2]);
    expect(r.recommended?.startMin).toBe(hm('22:40'));
  });

  it('AC-27 누락·중복·미확인이면 incomplete이고 문제 방향을 기준 목록 순서로 준다', () => {
    const broken = directions
      .filter((d) => d.dir !== '하남')
      .map((d) => (d.dir === '성남' ? { ...d, lastMin: null } : d));
    broken.unshift(broken.find((d) => d.dir === '수원')!);
    const r = compare('22:20', broken);
    expect(r).toMatchObject({ status: 'incomplete', recommended: null });
    expect(r.problemDirections).toEqual(['성남', '수원', '하남']);
    // 미확인(성남)과 중복(수원)은 세지 않고, 확인된 네 방향만 센다
    expect([...r.selected.eligibleDirections].sort()).toEqual(
      ['고양', '남양주', '의정부', '인천 부평'].sort(),
    );
  });

  it('AC-27 자료는 완전하지만 맞는 시각이 없으면 no_candidate', () => {
    const early = directions.map((d) => ({ ...d, lastMin: hm('21:00') }));
    expect(compare('23:00', early)).toMatchObject({
      status: 'no_candidate',
      recommended: null,
      problemDirections: [],
    });
  });

  it('AC-27 후보 밖의 시각과 기준에 없는 방향은 RangeError', () => {
    for (const start of [1250, 1265, 1420, NaN]) {
      expect(() => compareEvent(start, directions, members())).toThrow(RangeError);
    }
    expect(() => compare('22:40', [...directions, { dir: '파주', lastMin: 1400 }])).toThrow(
      RangeError,
    );
  });
});

describe('AC-28 중복 역과 입력 순서', () => {
  it('AC-28 수원·수원·서현의 순서를 바꾸면 인덱스만 달라진다', () => {
    const a = at(rank(['suwon', 'suwon', 'seohyeon'], 6), 'konkuk');
    expect(a.members.slice(0, 2).map((m) => m.leaveMin)).toEqual([hm('22:42'), hm('22:42')]);
    expect(a.firstLeavers).toEqual([0, 1]);
    const b = at(rank(['seohyeon', 'suwon', 'suwon'], 6), 'konkuk');
    expect(b.firstLeavers).toEqual([1, 2]);
    expect(b.members.map((m) => [m.index, m.station])).toEqual([
      [0, 'seohyeon'],
      [1, 'suwon'],
      [2, 'suwon'],
    ]);
    expect(b.groupLeaveMin).toBe(a.groupLeaveMin);
  });

  it('AC-28 3,875조합에서 순서를 뒤집거나 공통 도보를 바꿔도 순위가 같다', () => {
    const ids = STATIONS.map((s) => s.id);
    const combos: StationId[][] = [];
    const grow = (from: number, picked: StationId[]) => {
      if (picked.length) combos.push(picked);
      if (picked.length < 4) {
        for (let i = from; i < ids.length; i++) grow(i, [...picked, ids[i]!]);
      }
    };
    grow(0, []);
    expect(combos).toHaveLength(3875);

    const order = (r: HubResult[]) => r.map((x) => `${x.hub}:${x.rank}`).join();
    const leaves = (r: HubResult[]) => r.map((x) => `${x.hub}:${x.groupLeaveMin}`).join();
    const bad: string[] = [];
    for (const c of combos) {
      const base = rank(c, 6);
      const reversed = rank([...c].reverse(), 6);
      const sameOrder = leaves(base) === leaves(reversed) && order(base) === order(reversed);
      const sameWalk = order(rank(c, 0)) === order(base) && order(rank(c, 10)) === order(base);
      if (!sameOrder || !sameWalk) bad.push(c.join('+'));
    }
    expect(bad).toEqual([]);
  });
});
