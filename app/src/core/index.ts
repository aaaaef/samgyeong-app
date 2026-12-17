import {
  EVENT_DURATION_MIN,
  EVENT_FIRST_START,
  EVENT_LAST_START,
  EVENT_MIN_DIRECTIONS,
  EVENT_SHOP_ID,
  EVENT_STEP_MIN,
  KONKUK_DIRECTIONS,
} from '@/contract/konkuk';
import { BUFFER_MIN, findShop, HUBS, isStationId, MAX_MEMBERS, WALK_MAX, WALK_MIN } from '@/contract/places';
import { serviceInstant } from '@/contract/serviceDay';
import type { Core, EventResult, HubResult, ServiceDate, ServiceMin } from '@/contract/types';

// 명세 4번 C1~C6. 화면과 서버에 기대지 않고, 현재 시각은 인자로만 받는다.

const MINUTE_MS = 60_000;
const DAY_MIN = 1440;
/** 영업일은 04:00에 시작한다 */
const DAY_START_MIN = 240;
const SOON_MIN = 10;

/* ---- 입력 검사 ---- */

function assertInt(name: string, value: number): void {
  if (!Number.isInteger(value)) throw new RangeError(`${name}은(는) 정수여야 한다: ${value}`);
}

function assertWalk(walkMin: number): void {
  assertInt('도보', walkMin);
  if (walkMin < WALK_MIN || walkMin > WALK_MAX) {
    throw new RangeError(`도보는 ${WALK_MIN}~${WALK_MAX}분이다: ${walkMin}`);
  }
}

function assertMemberCount(count: number): void {
  if (count < 1 || count > MAX_MEMBERS) {
    throw new RangeError(`일행은 1~${MAX_MEMBERS}명이다: ${count}`);
  }
}

/** 자리에서 일어날 시각. 막차를 모르면 모른다 */
function leaveAt(lastMin: ServiceMin | null, walkMin: number, bufferMin: number): ServiceMin | null {
  if (lastMin === null) return null;
  assertInt('막차', lastMin);
  return lastMin - walkMin - bufferMin;
}

/* ---- C1 ---- */

export const rankHubs: Core['rankHubs'] = ({ members, walkMin, bufferMin }, table) => {
  assertMemberCount(members.length);
  assertWalk(walkMin);
  assertInt('여유', bufferMin);
  for (const station of members) {
    if (!isStationId(station)) throw new RangeError(`모르는 귀가역: ${station}`);
  }

  const results = HUBS.map(({ id: hub }): HubResult => {
    const times = members.map((station, index) => {
      const lastMin = table.last[hub][station]?.min ?? null;
      return { index, station, lastMin, leaveMin: leaveAt(lastMin, walkMin, bufferMin) };
    });
    const missing = [...new Set(times.filter((m) => m.lastMin === null).map((m) => m.station))];
    if (missing.length > 0) {
      return {
        hub,
        members: times,
        groupLeaveMin: null,
        groupLastMin: null,
        firstLeavers: [],
        missing,
        rank: null,
      };
    }
    const groupLeaveMin = Math.min(...times.map((m) => m.leaveMin!));
    return {
      hub,
      members: times,
      groupLeaveMin,
      groupLastMin: Math.min(...times.map((m) => m.lastMin!)),
      firstLeavers: times.filter((m) => m.leaveMin === groupLeaveMin).map((m) => m.index),
      missing,
      rank: null,
    };
  });

  // sort는 같은 값의 순서를 지키므로, 공동 순위는 번화가 표 순서로 남는다
  const ranked = results
    .filter((r) => r.groupLeaveMin !== null)
    .sort((a, b) => b.groupLeaveMin! - a.groupLeaveMin!);
  for (const r of ranked) {
    r.rank = 1 + ranked.filter((other) => other.groupLeaveMin! > r.groupLeaveMin!).length;
  }
  return [...ranked, ...results.filter((r) => r.groupLeaveMin === null)];
};

/* ---- C2 ---- */

export const explainChange: Core['explainChange'] = (prev, next) => {
  const before = prev[0];
  const top = next[0];
  if (!before || !top || before.rank === null || top.rank === null) return null;
  if (before.hub === top.hub) return null;

  // 이전 1위가 '새 일행에게' 어떤 동네가 됐는지를 본다
  const dropped = next.find((r) => r.hub === before.hub);
  if (!dropped || dropped.groupLeaveMin === null || top.groupLeaveMin === null) return null;
  const gainMin = top.groupLeaveMin - dropped.groupLeaveMin;
  if (gainMin === 0) return null;

  const who = dropped.members.find((m) => m.index === dropped.firstLeavers[0]);
  if (!who || who.lastMin === null) return null;
  return {
    from: before.hub,
    to: top.hub,
    station: who.station,
    fromLastMin: who.lastMin,
    gainMin,
  };
};

/* ---- C3 ---- */

export const bellState: Core['bellState'] = (leaveMin, lastMin, walkMin, nowMin) => {
  assertInt('인정 종', leaveMin);
  assertInt('막차', lastMin);
  assertWalk(walkMin);
  assertInt('현재 분', nowMin);
  if (nowMin > lastMin - walkMin) return 'late';
  if (nowMin >= leaveMin) return 'now';
  if (nowMin >= leaveMin - SOON_MIN) return 'soon';
  return 'before';
};

/* ---- C4 ---- */

/** 그 순간이 한국 시간으로 며칠인가. 기기 시간대를 쓰지 않는다 */
const koreanDate = (ms: number): ServiceDate => new Date(ms + 9 * 60 * MINUTE_MS).toISOString().slice(0, 10);

function assertDate(now: Date): void {
  if (Number.isNaN(now.getTime())) throw new RangeError('현재 시각이 올바르지 않다');
}

export const serviceClock: Core['serviceClock'] = (now) => {
  assertDate(now);
  // 04:00에 날짜가 바뀌도록 네 시간 당겨서 날짜를 읽는다
  const serviceDate = koreanDate(now.getTime() - DAY_START_MIN * MINUTE_MS);
  return { serviceDate, nowMin: minutesSince(serviceDate, now) };
};

export const minutesSince: Core['minutesSince'] = (serviceDate, now) => {
  assertDate(now);
  const start = serviceInstant(serviceDate, 0);
  // 2026-02-30처럼 다른 날로 넘어가는 날짜도 막는다
  if (Number.isNaN(start) || koreanDate(start) !== serviceDate) {
    throw new RangeError(`없는 날짜: ${serviceDate}`);
  }
  return Math.floor((now.getTime() - start) / MINUTE_MS);
};

/* ---- C5 ---- */

export const formatMin: Core['formatMin'] = (min) => {
  assertInt('시각', min);
  // nextDay 하나로는 전날이나 이틀 뒤를 나타낼 수 없다
  if (min < 0 || min >= 2 * DAY_MIN) throw new RangeError(`나타낼 수 없는 시각: ${min}`);
  const two = (n: number) => String(n).padStart(2, '0');
  const inDay = min % DAY_MIN;
  return { text: `${two(Math.floor(inDay / 60))}:${two(inDay % 60)}`, nextDay: min >= DAY_MIN };
};

/* ---- C6 ---- */

export const compareEvent: Core['compareEvent'] = (startMin, directions, members) => {
  const starts: ServiceMin[] = [];
  for (let s = EVENT_FIRST_START; s <= EVENT_LAST_START; s += EVENT_STEP_MIN) starts.push(s);
  if (!starts.includes(startMin)) throw new RangeError(`행사 시작 후보가 아니다: ${startMin}`);

  assertMemberCount(members.length);
  for (const m of members) if (m.leaveMin !== null) assertInt('출발 시각', m.leaveMin);

  const known: readonly string[] = KONKUK_DIRECTIONS;
  for (const { dir } of directions) {
    if (!known.includes(dir)) throw new RangeError(`기준에 없는 방향: ${dir}`);
  }

  const { walkMin } = findShop(EVENT_SHOP_ID)!;
  const checked = KONKUK_DIRECTIONS.map((dir) => {
    const leaves = directions
      .filter((d) => d.dir === dir)
      .map((d) => leaveAt(d.lastMin, walkMin, BUFFER_MIN));
    // 누락(0건)과 중복(2건 이상)은 막차를 모르는 것과 같다
    return { dir, leaveMin: leaves.length === 1 ? leaves[0]! : null };
  });

  const evaluate = (start: ServiceMin): EventResult => {
    const endMin = start + EVENT_DURATION_MIN;
    const canStay = (m: { leaveMin: ServiceMin | null }) => m.leaveMin !== null && m.leaveMin >= endMin;
    return {
      startMin: start,
      endMin,
      eligibleDirections: checked.filter(canStay).map((d) => d.dir),
      eligibleMemberIndices: members.filter(canStay).map((m) => m.index),
    };
  };

  const selected = evaluate(startMin);
  const problemDirections = checked.filter((d) => d.leaveMin === null).map((d) => d.dir);
  if (problemDirections.length > 0) {
    return { status: 'incomplete', selected, recommended: null, problemDirections };
  }
  const recommended =
    starts.map(evaluate).findLast((r) => r.eligibleDirections.length >= EVENT_MIN_DIRECTIONS) ?? null;
  return {
    status: recommended ? 'ok' : 'no_candidate',
    selected,
    recommended,
    problemDirections,
  };
};
