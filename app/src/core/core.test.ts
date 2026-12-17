// 판정용 테스트(tests/acceptance/core.test.ts)에 없는 경계 조건만 둔다.
import { describe, expect, it } from 'vitest';
import { KONKUK_DIRECTIONS } from '@/contract/konkuk';
import { HUBS, STATIONS } from '@/contract/places';
import type { HubId, MemberTime, StationId, Timetable } from '@/contract/types';
import { bellState, compareEvent, explainChange, formatMin, minutesSince, rankHubs, serviceClock } from '.';

/** 모든 칸이 base이고, 적은 칸만 다른 막차표 */
function tableOf(base: number | null, cells: Partial<Record<HubId, Partial<Record<StationId, number | null>>>> = {}) {
  const cell = (min: number | null) => (min === null ? null : { min, queriedOn: '2026-12-04' });
  const last = Object.fromEntries(
    HUBS.map((h) => [
      h.id,
      Object.fromEntries(
        STATIONS.map((s) => {
          const own = cells[h.id]?.[s.id];
          return [s.id, cell(own === undefined ? base : own)];
        }),
      ),
    ]),
  );
  return { version: 'test', dayType: 'weekday', last } as Timetable;
}
const rank = (members: StationId[], table: Timetable, walkMin = 5) =>
  rankHubs({ members, walkMin, bufferMin: 15 }, table);

describe('C1 rankHubs', () => {
  it('여섯 곳이 모두 같으면 모두 1위이고 표 순서다', () => {
    expect(rank(['daehwa'], tableOf(1400)).map((r) => [r.hub, r.rank])).toEqual(HUBS.map((h) => [h.id, 1]));
  });

  it('공동 순위가 세 곳이면 다음은 4위다', () => {
    const t = tableOf(1300, {
      hongdae: { daehwa: 1390 },
      gangnam: { daehwa: 1400 },
      seongsu: { daehwa: 1400 },
      konkuk: { daehwa: 1400 },
    });
    expect(rank(['daehwa'], t).map((r) => [r.hub, r.rank])).toEqual([
      ['gangnam', 1],
      ['seongsu', 1],
      ['konkuk', 1],
      ['hongdae', 4],
      ['jongno3ga', 5],
      ['euljiro3ga', 5],
    ]);
  });

  it('자정을 넘는 막차가 자정 전 막차보다 늦다', () => {
    const t = tableOf(1439, { konkuk: { daehwa: 1448 } });
    expect(rank(['daehwa'], t)[0]).toMatchObject({ hub: 'konkuk', groupLastMin: 1448, rank: 1 });
  });

  it('모두 모르면 여섯 곳 모두 순위가 없고, 모르는 역은 입력 순서로 남는다', () => {
    const r = rank(['seohyeon', 'daehwa', 'seohyeon'], tableOf(null));
    expect(r.map((x) => [x.hub, x.rank])).toEqual(HUBS.map((h) => [h.id, null]));
    expect(r[0]!.missing).toEqual(['seohyeon', 'daehwa']);
  });

  it('모르는 사람이 가장 이른 사람이 아니어도 추천하지 않는다', () => {
    const t = tableOf(1300, { hongdae: { daehwa: 1500, seohyeon: null } });
    const r = rank(['daehwa', 'seohyeon'], t);
    expect(r[0]!.hub).toBe('jongno3ga');
    expect(r.at(-1)).toMatchObject({ hub: 'hongdae', rank: null, groupLeaveMin: null });
  });

  it('다른 역이라도 시각이 같으면 함께 먼저 일어난다', () => {
    const t = tableOf(1400, { hongdae: { suwon: 1410 } });
    expect(rank(['daehwa', 'suwon', 'bupyeong'], t).find((r) => r.hub === 'hongdae')!.firstLeavers).toEqual([0, 2]);
  });

  it('목록에 없는 역과 정수가 아닌 막차는 RangeError', () => {
    expect(() => rank(['busan' as StationId], tableOf(1400))).toThrow(RangeError);
    expect(() => rank(['daehwa'], tableOf(1400.5))).toThrow(RangeError);
  });
});

describe('C2 explainChange', () => {
  const t = tableOf(1300, {
    hongdae: { daehwa: 1430, seohyeon: 1390, suwon: 1390 },
    konkuk: { daehwa: 1410, seohyeon: 1412, suwon: 1405 },
  });

  it('함께 먼저 일어나는 사람이 여럿이면 입력 순서로 첫 사람을 댄다', () => {
    expect(explainChange(rank(['daehwa'], t), rank(['daehwa', 'suwon', 'seohyeon'], t))).toEqual({
      from: 'hongdae',
      to: 'konkuk',
      station: 'suwon',
      fromLastMin: 1390,
      gainMin: 15,
    });
  });

  it('친구가 빠져 바뀐 때도 새 결과에서 이전 1위의 가장 이른 사람을 댄다', () => {
    expect(explainChange(rank(['daehwa', 'seohyeon'], t), rank(['daehwa'], t))).toEqual({
      from: 'konkuk',
      to: 'hongdae',
      station: 'daehwa',
      fromLastMin: 1410,
      gainMin: 20,
    });
  });

  it('도보가 함께 바뀌어도 새 결과끼리만 비교한다', () => {
    expect(explainChange(rank(['daehwa'], t, 0), rank(['daehwa', 'seohyeon'], t, 30))!.gainMin).toBe(20);
  });

  it('결과가 비어 있으면 null', () => {
    expect(explainChange([], rank(['daehwa'], t))).toBeNull();
    expect(explainChange(rank(['daehwa'], t), [])).toBeNull();
  });
});

describe('C3 bellState', () => {
  it('자정을 넘는 막차. 홍대입구에서 사우', () => {
    const at = (now: number) => bellState(1427, 1448, 6, now);
    expect([1416, 1417, 1427, 1442, 1443].map(at)).toEqual(['before', 'soon', 'now', 'now', 'late']);
  });

  it('여유가 0이면 정각만 now다', () => {
    expect([1394, 1395, 1396].map((now) => bellState(1395, 1400, 5, now))).toEqual(['soon', 'now', 'late']);
  });

  it('다음 날 같은 시각에 열어도 지난 종이다', () => {
    const now = minutesSince('2026-12-18', new Date('2026-12-19T23:00:00+09:00'));
    expect(bellState(1387, 1408, 6, now)).toBe('late');
  });

  it('정수가 아니거나 도보가 범위 밖이면 RangeError', () => {
    expect(() => bellState(NaN, 1448, 6, 1400)).toThrow(RangeError);
    expect(() => bellState(1427, 1448.5, 6, 1400)).toThrow(RangeError);
    expect(() => bellState(1427, 1448, 31, 1400)).toThrow(RangeError);
    expect(() => bellState(1427, 1448, 6, NaN)).toThrow(RangeError);
  });
});

describe('C4 시계', () => {
  it('영업일 이전은 음수로 세고 초는 늘 아래로 버린다', () => {
    const since = (now: string) => minutesSince('2026-12-18', new Date(now));
    expect(since('2026-12-18T00:00:59.999+09:00')).toBe(0);
    expect(since('2026-12-17T23:59:30+09:00')).toBe(-1);
  });

  it('윤일과 월말을 넘는다', () => {
    expect(serviceClock(new Date('2028-03-01T03:59:00+09:00'))).toEqual({
      serviceDate: '2028-02-29',
      nowMin: 1679,
    });
  });

  it('하루의 모든 분에서 두 함수가 맞고 240~1679를 벗어나지 않는다', () => {
    const start = Date.parse('2026-12-18T04:00:00+09:00');
    for (let i = 0; i < 1440; i++) {
      expect(serviceClock(new Date(start + i * 60_000))).toEqual({ serviceDate: '2026-12-18', nowMin: 240 + i });
    }
  });

  it('없는 날짜와 잘못된 시각은 RangeError', () => {
    const now = new Date('2026-12-18T18:40:00+09:00');
    for (const bad of ['', '2026-02-30', '2026-13-01', '2026-1-1', '2026-12-18T00:00']) {
      expect(() => minutesSince(bad, now), bad).toThrow(RangeError);
    }
    expect(() => serviceClock(new Date(NaN))).toThrow(RangeError);
    expect(() => minutesSince('2026-12-18', new Date(NaN))).toThrow(RangeError);
  });
});

describe('C5 formatMin', () => {
  it('당일 00:00부터 다음 날 23:59까지만 나타낸다', () => {
    expect(formatMin(0)).toEqual({ text: '00:00', nextDay: false });
    expect(formatMin(2879)).toEqual({ text: '23:59', nextDay: true });
    for (const bad of [-1, 2880, Infinity]) expect(() => formatMin(bad)).toThrow(RangeError);
  });
});

describe('C6 compareEvent', () => {
  const members: MemberTime[] = [{ index: 0, station: 'daehwa', lastMin: 1408, leaveMin: 1387 }];
  const all = (lastMin: number | null) => KONKUK_DIRECTIONS.map((dir) => ({ dir, lastMin }));
  /** 시작이 start인 행사가 끝날 때 딱 일어나는 막차 (도보 6, 여유 15) */
  const lastFor = (start: number) => start + 20 + 21;

  it('출발이 종료와 같으면 참여하고 1분 이르면 못 한다', () => {
    expect(compareEvent(1380, all(lastFor(1380)), members).selected.eligibleDirections).toHaveLength(7);
    expect(compareEvent(1380, all(lastFor(1380) - 1), members).selected.eligibleDirections).toHaveLength(0);
  });

  it('첫 후보와 마지막 후보도 추천할 수 있다', () => {
    expect(compareEvent(1380, all(lastFor(1260)), members).recommended?.startMin).toBe(1260);
    expect(compareEvent(1380, all(1600), members).recommended?.startMin).toBe(1410);
    expect(compareEvent(1380, all(lastFor(1260) - 1), members).status).toBe('no_candidate');
  });

  it('6방향이면 추천하고 5방향이면 추천하지 않는다', () => {
    const early = (n: number) => all(1600).map((d, i) => (i < n ? { ...d, lastMin: 1200 } : d));
    expect(compareEvent(1380, early(1), members).status).toBe('ok');
    expect(compareEvent(1380, early(2), members).status).toBe('no_candidate');
  });

  it('맞는 시각도 없고 자료도 불완전하면 incomplete가 먼저다', () => {
    const r = compareEvent(1380, all(1200).slice(1), members);
    expect(r).toMatchObject({ status: 'incomplete', recommended: null, problemDirections: ['성남'] });
  });

  it('6방향이 확인돼 충분해 보여도 하나를 모르면 추천하지 않는다', () => {
    const r = compareEvent(1380, all(1600).slice(0, 6), members);
    expect(r).toMatchObject({ status: 'incomplete', recommended: null, problemDirections: ['하남'] });
    expect(r.selected.eligibleDirections).toHaveLength(6);
  });

  it('같은 값으로 두 번 적혀도 중복이고, 자료가 비면 7방향 모두 문제다', () => {
    const twice = [...all(1600), { dir: '고양', lastMin: 1600 }];
    expect(compareEvent(1380, twice, members).problemDirections).toEqual(['고양']);
    expect(compareEvent(1380, [], members).problemDirections).toEqual([...KONKUK_DIRECTIONS]);
  });

  it('일행이 0명·5명이거나 막차가 정수가 아니면 RangeError', () => {
    expect(() => compareEvent(1380, all(1600), [])).toThrow(RangeError);
    expect(() => compareEvent(1380, all(1600), Array(5).fill(members[0]))).toThrow(RangeError);
    expect(() => compareEvent(1380, all(NaN), members)).toThrow(RangeError);
  });
});
