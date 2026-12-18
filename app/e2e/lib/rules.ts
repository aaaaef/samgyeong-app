// 어떤 순서로 눌러도 지켜야 할 것 6개. 어긴 것을 '[번호] 설명'으로 돌려준다.
import {
  BUFFER, bellOf, bellText, clockText, HUBS, hubName, lastOf, minutesFrom, ranking, readTimes,
  SHOPS, stationName, type Blank, type Hub, type ShopId, type Station,
} from './oracle';
import type { Screen } from './screen';

export interface Party {
  members: Station[];
  walk: number;
}
/** 서버가 돌려준 통행첩 */
export interface PassData {
  token: string;
  hub: Hub;
  shopId: string | null;
  serviceDate: string;
  walkMin: number;
  bufferMin: number;
  members: { station: Station; lastMin: number; leaveMin: number }[];
  groupLeaveMin: number;
  isDemo: boolean;
  expiresAt: string;
}
export interface Ring {
  kind: 'sound' | 'vibrate';
  token: string;
  /** 울린 순간 화면 시계의 분 */
  min: number;
  /** 종을 켜 둔 사람. 모르면 일행 누구의 시각이든 받는다 */
  station?: Station;
}
export interface Seen {
  members: Station[];
  walk: number;
  leaves: Partial<Record<Hub, number>>;
}
export interface Expected {
  party: Party;
  blanks: readonly Blank[];
  /** 지금까지 S1에서 본 것. 2번을 비교한다 */
  history: Seen[];
  passes: Map<string, PassData>;
  rings: Ring[];
  errors: string[];
  offline: boolean;
  /** 통행첩마다 '나는 누구'로 보여야 할 사람. 정해지지 않은 통행첩은 넣지 않는다 */
  who: Map<string, Station>;
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (m: readonly Station[]) => [...m].sort();
/** small의 사람이 big에 모두 들어 있나. 같은 역이 둘이면 둘 다 있어야 한다 */
function includesAll(big: readonly Station[], small: readonly Station[]): boolean {
  const left = [...big];
  return small.every((s) => {
    const i = left.indexOf(s);
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  });
}

/** S1 순위 줄에 보이는 일어날 시각 */
export function seenOn(s: Screen): Seen {
  const leaves: Seen['leaves'] = {};
  for (const row of s.rows) {
    const t = readTimes(row.text).at(-1);
    if (row.rank !== '' && t !== undefined) leaves[row.hub] = t;
  }
  return { members: s.members, walk: s.walk ?? 0, leaves };
}

/** 2번. 사람이 늘거나 도보가 늘었는데 늦어진 동네 */
export function laterThanBefore(before: Seen, after: Seen): string[] {
  if (!includesAll(after.members, before.members) || after.walk < before.walk) return [];
  return HUBS.flatMap(([hub]) => {
    const a = before.leaves[hub];
    const b = after.leaves[hub];
    return a !== undefined && b !== undefined && b > a
      ? [`[2] ${hubName(hub)} ${clockText(a)} → ${clockText(b)} (${before.members}/${before.walk}분 → ${after.members}/${after.walk}분)`]
      : [];
  });
}

function checkHome(s: Screen, e: Expected, bad: string[]): void {
  const { members, walk } = e.party;
  if (!same(s.members, members)) bad.push(`[4] 고른 사람이 다르다. 화면 ${s.members}, 기대 ${members}`);
  if (members.length === 0) {
    if (s.leave || s.topHub || s.rows.some((r) => r.rank !== '')) bad.push('[3] 아무도 없는데 추천이 있다');
    return;
  }
  if (s.walk !== walk) bad.push(`[4] 도보가 다르다. 화면 ${s.walk}, 기대 ${walk}`);
  const want = ranking(members, walk, e.blanks);
  const top = want[0]!;
  if (!same(s.rows.map((r) => r.hub), want.map((r) => r.hub))) bad.push(`[1] 순위 순서: ${s.rows.map((r) => r.hub)}`);
  for (const row of want) {
    const shown = s.rows.find((r) => r.hub === row.hub);
    if (!shown) {
      bad.push(`[6] ${row.hub} 줄이 없다`);
      continue;
    }
    if (row.rank === null) {
      if (shown.rank !== '' || shown.clickable || s.topHub === row.hub) bad.push(`[3] 막차를 모르는 ${row.hub}를 추천한다`);
      if (readTimes(shown.text).length) bad.push(`[3] 막차를 모르는 ${row.hub}에 시각이 있다: ${shown.text}`);
      for (const m of row.missing) {
        if (!shown.text.includes(stationName(m))) bad.push(`[3] ${row.hub}에 모르는 역 ${m}이 없다: ${shown.text}`);
      }
    } else {
      if (shown.rank !== String(row.rank)) bad.push(`[1] ${row.hub} 순위 ${shown.rank}, 기대 ${row.rank}`);
      if (!shown.clickable) bad.push(`[1] 순위가 있는 ${row.hub}를 누를 수 없다`);
      if (readTimes(shown.text).at(-1) !== row.leave) bad.push(`[1] ${row.hub} ${shown.text}, 기대 ${clockText(row.leave!)}`);
    }
  }
  if (top.rank === null) {
    if (s.leave || s.topHub) bad.push('[3] 순위 있는 동네가 없는데 추천이 있다');
    if (!s.text.includes('아직 막차를 확인하지 못했어요')) bad.push('[3] 모르는 까닭을 말하지 않는다');
    return;
  }
  // 한 명이면 순위만 보여 주고 큰 추천은 두 명부터다. 보여 줬다면 맞아야 한다
  const big = members.length > 1 || s.topHub !== null || s.leave !== null;
  if (big && s.topHub !== top.hub) bad.push(`[1] 1위 ${s.topHub}, 기대 ${top.hub}`);
  if (big && s.last?.min !== top.last) bad.push(`[1] 첫 막차 ${s.last?.min}, 기대 ${top.last}`);
  if (big && s.leave?.min !== top.leave) bad.push(`[1] 첫 종 ${s.leave?.min}, 기대 ${top.leave}`);
  if (members.length === 1 && !/돌아가는 밤/.test(s.text)) bad.push('[6] 한 명일 때 제목이 없다');
  const now = seenOn(s);
  for (const before of e.history) bad.push(...laterThanBefore(before, now));
}

/** 사람별 시각이 hub와 도보에 맞고, 큰 시각이 그중 가장 이르다 */
function checkPeople(
  s: Screen, people: readonly { station: Station; count: number; last: number; leave: number }[],
  hub: Hub, members: readonly Station[], walk: number, blanks: readonly Blank[], bad: string[],
): void {
  const shown = people.flatMap((p) => Array<Station>(p.count).fill(p.station));
  if (!same(sorted(shown), sorted(members))) bad.push(`[4] 사람이 다르다. 화면 ${shown}, 기대 ${members}`);
  for (const p of people) {
    const last = lastOf(hub, p.station, blanks);
    if (last === null) bad.push(`[3] 모르는 막차에 시각이 있다: ${p.station} ${p.last}`);
    else if (p.last !== last || p.leave !== last - walk - BUFFER) {
      bad.push(`[4] ${p.station} ${clockText(p.leave)}(막차 ${clockText(p.last)}), 기대 ${clockText(last - walk - BUFFER)}(${clockText(last)})`);
    }
  }
  const first = Math.min(...people.map((p) => p.leave));
  if (people.length && s.leave?.min !== first) bad.push(`[1] 첫 종 ${s.leave?.min}, 가장 이른 사람 ${first}`);
}

export const passNow = (s: Screen, p: PassData) => s.demoMin ?? minutesFrom(p.serviceDate, s.now);

function checkPass(s: Screen, e: Expected, bad: string[]): void {
  const token = s.path.split('/')[2]!;
  const pass = e.passes.get(token);
  if (!pass) {
    bad.push(`[4] 서버에 없는 통행첩이 열렸다: ${token}`);
    return;
  }
  checkPeople(s, s.people, pass.hub, pass.members.map((m) => m.station), pass.walkMin, [], bad);
  if (s.leave?.min !== pass.groupLeaveMin) bad.push(`[4] 첫 종 화면 ${s.leave?.min}, 통행첩 ${pass.groupLeaveMin}`);
  if (!s.title.includes(hubName(pass.hub))) bad.push(`[4] 동네 이름: ${s.title}`);
  if (pass.shopId && !s.text.includes(SHOPS[pass.shopId as ShopId].name)) bad.push('[4] 가게 이름이 없다');
  if ((s.demoMin !== null) !== pass.isDemo) bad.push(`[4] 통행첩과 탭의 모드가 다르다 (시연 ${pass.isDemo})`);
  const me = s.people.find((p) => p.chosen);
  if (!me) {
    bad.push('[4] 고른 사람이 없다');
    return;
  }
  const who = e.who.get(token);
  if (who && me.station !== who) bad.push(`[4] '나는 누구'가 바뀌었다. 화면 ${stationName(me.station)}행, 고른 사람 ${stationName(who)}행`);
  if (readTimes(s.bellHeading ?? '')[0] !== me.leave) bad.push(`[4] 알림 시각 '${s.bellHeading}', 고른 사람 ${clockText(me.leave)}`);
  const want = bellText(me.leave, me.last, pass.walkMin, passNow(s, pass));
  if (!s.text.includes(want)) bad.push(`[5] 종 문구가 '${want}'가 아니다 (지금 ${passNow(s, pass)}, 종 ${me.leave})`);
}

/** 울린 종이 모두 제때 한 번씩인가 */
export function checkRings(rings: readonly Ring[], passes: Map<string, PassData>): string[] {
  const bad: string[] = [];
  const times = new Map<string, number>();
  for (const r of rings) {
    const pass = passes.get(r.token);
    if (!pass) {
      bad.push(`[5] 통행첩이 아닌 화면에서 울렸다: ${r.token}`);
      continue;
    }
    const owners = pass.members.filter((m) => !r.station || m.station === r.station);
    if (!owners.some((m) => bellOf(m.leaveMin, m.lastMin, pass.walkMin, r.min) === 'now')) {
      bad.push(`[5] 일어날 시각이 아닌 ${clockText(r.min)}에 울렸다`);
    }
    const id = `${r.token} ${r.kind}`;
    times.set(id, (times.get(id) ?? 0) + 1);
  }
  for (const [id, n] of times) if (n > 1) bad.push(`[5] ${n}번 울렸다: ${id}`);
  return bad;
}

export function broken(s: Screen, e: Expected): string[] {
  const bad: string[] = [];
  // 6. 빈 화면, 잘못된 글자, 콘솔 오류, 가로 넘침
  if (!s.title || s.text.length < 30) bad.push(`[6] 빈 화면: '${s.text}'`);
  const word = s.text.match(/NaN|undefined|null|\[object|Infinity|Invalid Date|Application error/);
  if (word) bad.push(`[6] 화면에 ${word[0]}`);
  for (const error of e.errors) bad.push(`[6] 콘솔 오류: ${error}`);
  if (s.overflow > 0) bad.push(`[6] 가로로 ${s.overflow}px 넘친다`);
  for (const t of [s.leave, s.last]) {
    if (t && readTimes(t.text)[0] !== t.min) bad.push(`[4] 보이는 글자 '${t.text}'와 값 ${t.min}이 다르다`);
  }
  if (s.leave && s.last && s.walk !== null && s.leave.min !== s.last.min - s.walk - BUFFER) {
    bad.push(`[1] 첫 종 ${s.leave.min} ≠ 첫 막차 ${s.last.min} − ${s.walk} − ${BUFFER}`);
  }

  if (s.kind === 'home') checkHome(s, e, bad);
  // 만들고 난 뒤의 안내 화면이 아니면 사람별 시각이 있어야 한다
  const sent = /저장하지 못했어요|통행첩을 저장했어요|저장하는 중/.test(s.text);
  if (s.kind === 'make' && !sent && e.party.members.length && s.hub && !s.people.length) bad.push('[6] 만들기 화면에 사람이 없다');
  if (s.kind === 'make' && s.people.length) {
    checkPeople(s, s.people, s.hub as Hub, e.party.members, shopWalk(s) ?? e.party.walk, e.blanks, bad);
  }
  if (s.kind === 'shop' && s.path.slice(3) in SHOPS) {
    if (!same(s.members, e.party.members)) bad.push(`[4] 고른 사람이 다르다. 화면 ${s.members}, 기대 ${e.party.members}`);
    if (s.leave) checkPeople(s, s.seats, 'konkuk', e.party.members, SHOPS[s.path.slice(3) as ShopId].walk, e.blanks, bad);
    else if (e.party.members.length && e.party.members.every((m) => lastOf('konkuk', m, e.blanks) !== null)) {
      bad.push('[1] 가게 화면에 첫 종이 없다');
    }
  }
  if (s.kind === 'pass') {
    if (s.people.length) checkPass(s, e, bad);
    else if (!e.offline || !s.text.includes('연 적 있는 통행첩만')) bad.push(`[6] 통행첩이 보이지 않는다: ${s.text.slice(0, 80)}`);
  }
  bad.push(...checkRings(e.rings, e.passes));
  return bad;
}

/** S2에서 가게가 정한 도보. 가게가 없으면 null */
function shopWalk(s: Screen): number | null {
  const shop = s.shop as ShopId | null;
  return shop && shop in SHOPS && s.hub === 'konkuk' ? SHOPS[shop].walk : null;
}
