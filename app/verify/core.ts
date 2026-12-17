import {
  EVENT_DURATION_MIN, EVENT_FIRST_START, EVENT_LAST_START, EVENT_MIN_DIRECTIONS,
  EVENT_SHOP_ID, EVENT_STEP_MIN, KONKUK_DIRECTIONS,
} from '@/contract/konkuk';
import {
  BUFFER_MIN, findShop, HUBS, isStationId, MAX_MEMBERS, WALK_MAX, WALK_MIN,
} from '@/contract/places';
import type { Core, EventResult, HubResult, StationId } from '@/contract/types';

function checkInteger(value: number, min = 0, max = Number.MAX_SAFE_INTEGER) {
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new RangeError(`허용 범위 밖의 값: ${value}`);
  }
}

export const rankHubs: Core['rankHubs'] = ({ members, walkMin, bufferMin }, table) => {
  checkInteger(members.length, 1, MAX_MEMBERS);
  checkInteger(walkMin, WALK_MIN, WALK_MAX);
  checkInteger(bufferMin);
  if (!members.every(isStationId)) throw new RangeError('알 수 없는 귀가역');

  const results = HUBS.map<HubResult>(({ id: hub }) => {
    const missing = new Set<StationId>();
    let earliest = Infinity;
    const times = members.map((station, index) => {
      const lastMin = table.last[hub][station]?.min ?? null;
      if (lastMin === null) {
        missing.add(station);
        return { index, station, lastMin, leaveMin: null };
      }
      checkInteger(lastMin);
      earliest = Math.min(earliest, lastMin);
      return { index, station, lastMin, leaveMin: lastMin - walkMin - bufferMin };
    });

    return {
      hub, members: times, missing: [...missing], rank: null,
      groupLastMin: missing.size ? null : earliest,
      groupLeaveMin: missing.size ? null : earliest - walkMin - bufferMin,
      firstLeavers: missing.size ? [] : times.filter(m => m.lastMin === earliest).map(m => m.index),
    };
  });

  // 안정 정렬로 동점과 순위 없는 동네 모두 HUBS 순서를 유지한다.
  results.sort((a, b) => {
    if (a.groupLeaveMin === null) return b.groupLeaveMin === null ? 0 : 1;
    if (b.groupLeaveMin === null) return -1;
    return b.groupLeaveMin - a.groupLeaveMin;
  });
  results.forEach((row, i) => {
    if (row.groupLeaveMin === null) return;
    const previous = results[i - 1];
    row.rank = previous?.groupLeaveMin === row.groupLeaveMin ? previous.rank : i + 1;
  });
  return results;
};

export const explainChange: Core['explainChange'] = (prev, next) => {
  const before = prev[0];
  const winner = next[0];
  if (!before?.rank || !winner?.rank || before.hub === winner.hub) return null;

  const former = next.find(row => row.hub === before.hub);
  if (!former?.rank || former.groupLeaveMin === null || winner.groupLeaveMin === null) return null;
  const gainMin = winner.groupLeaveMin - former.groupLeaveMin;
  const member = former.members.find(m => m.index === former.firstLeavers[0]);
  if (gainMin === 0 || member?.lastMin == null) return null;
  return {
    from: before.hub, to: winner.hub, station: member.station,
    fromLastMin: member.lastMin, gainMin,
  };
};

export const bellState: Core['bellState'] = (leaveMin, lastMin, walkMin, nowMin) => {
  checkInteger(leaveMin);
  checkInteger(lastMin);
  checkInteger(walkMin, WALK_MIN, WALK_MAX);
  checkInteger(nowMin);
  if (nowMin > lastMin - walkMin) return 'late';
  if (nowMin >= leaveMin) return 'now';
  if (nowMin >= leaveMin - 10) return 'soon';
  return 'before';
};

const MINUTE_MS = 60_000;
const KST_OFFSET = 9 * 60;
const SERVICE_START = 4 * 60;

export const minutesSince: Core['minutesSince'] = (serviceDate, now) => {
  const midnight = new Date(serviceDate + 'T00:00:00Z');
  if (midnight.toISOString().slice(0, 10) !== serviceDate || !Number.isFinite(now.getTime())) {
    throw new RangeError('잘못된 날짜');
  }
  return Math.floor((now.getTime() - midnight.getTime()) / MINUTE_MS) + KST_OFFSET;
};

export const serviceClock: Core['serviceClock'] = now => {
  // 한국 시각을 4시간 당긴 날짜가 영업일이다.
  const shifted = new Date(now.getTime() + (KST_OFFSET - SERVICE_START) * MINUTE_MS);
  const serviceDate = shifted.toISOString().slice(0, 10);
  return { serviceDate, nowMin: minutesSince(serviceDate, now) };
};

export const formatMin: Core['formatMin'] = min => {
  checkInteger(min);
  const pad = (n: number) => String(n).padStart(2, '0');
  const text = pad(Math.floor(min / 60) % 24) + ':' + pad(min % 60);
  return { text, nextDay: min >= 1440 };
};

const eventMargin = findShop(EVENT_SHOP_ID)!.walkMin + BUFFER_MIN;

export const compareEvent: Core['compareEvent'] = (startMin, directions, members) => {
  checkInteger(startMin, EVENT_FIRST_START, EVENT_LAST_START);
  if ((startMin - EVENT_FIRST_START) % EVENT_STEP_MIN !== 0) {
    throw new RangeError('행사 시작 후보가 아닌 시각');
  }
  checkInteger(members.length, 1, MAX_MEMBERS);
  for (const { lastMin, leaveMin } of members) {
    if (lastMin !== null) checkInteger(lastMin);
    if (leaveMin !== null) checkInteger(leaveMin);
  }

  const departures = new Map<string, number | null>();
  for (const { dir, lastMin } of directions) {
    if (!KONKUK_DIRECTIONS.some(d => d === dir)) throw new RangeError('알 수 없는 방향');
    if (lastMin !== null) checkInteger(lastMin);
    // 중복은 이후에 값이 더 들어와도 미확인으로 남긴다.
    departures.set(dir, departures.has(dir) || lastMin === null ? null : lastMin - eventMargin);
  }
  const problemDirections = KONKUK_DIRECTIONS.filter(dir => departures.get(dir) == null);

  function evaluate(start: number): EventResult {
    const endMin = start + EVENT_DURATION_MIN;
    return {
      startMin: start, endMin,
      eligibleDirections: KONKUK_DIRECTIONS.filter(dir => (departures.get(dir) ?? -Infinity) >= endMin),
      eligibleMemberIndices: members
        .filter(m => m.lastMin !== null && m.leaveMin !== null && m.leaveMin >= endMin)
        .map(m => m.index),
    };
  }

  const selected = evaluate(startMin);
  if (problemDirections.length) {
    return { status: 'incomplete', selected, recommended: null, problemDirections };
  }
  for (let start = EVENT_LAST_START; start >= EVENT_FIRST_START; start -= EVENT_STEP_MIN) {
    const recommended = evaluate(start);
    if (recommended.eligibleDirections.length >= EVENT_MIN_DIRECTIONS) {
      return { status: 'ok', selected, recommended, problemDirections };
    }
  }
  return { status: 'no_candidate', selected, recommended: null, problemDirections };
};
