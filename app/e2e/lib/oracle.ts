// 정답지. 앱 코드를 불러오지 않고 정해진 규칙과 원자료(data/lasttrains.json)만으로 다시 만든다.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** [id, 화면 이름, 원자료 이름]. 순위가 같을 때의 표시 순서이기도 하다 */
export const HUBS = [
  ['hongdae', '홍대입구', '홍대'],
  ['jongno3ga', '종로3가', '종로3가'],
  ['euljiro3ga', '을지로3가', '을지로'],
  ['gangnam', '강남', '강남역'],
  ['seongsu', '성수', '성수'],
  ['konkuk', '건대입구', '건대'],
] as const;
export const STATIONS = [
  ['daehwa', '대화'], ['suwon', '수원'], ['bupyeong', '부평'], ['uijeongbu', '의정부'],
  ['seohyeon', '서현'], ['suji', '수지구청'], ['giheung', '기흥'], ['dongtan', '동탄'],
  ['yeongtong', '영통'], ['bucheon', '부천'], ['geomam', '검암'], ['unjeong', '운정'],
  ['sau', '사우'], ['donong', '도농'], ['hanam', '하남검단산'],
] as const;
export type Hub = (typeof HUBS)[number][0];
export type Station = (typeof STATIONS)[number][0];
export const SHOPS = {
  'konkuk-a': { name: '청춘포차 (시연용)', walk: 6 },
  'konkuk-b': { name: '달빛식당 (시연용)', walk: 10 },
} as const;
export type ShopId = keyof typeof SHOPS;
export const BUFFER = 15;
export const DEMO_DATE = '2026-12-18';

export const hubName = (id: string) => HUBS.find((h) => h[0] === id)![1];
export const stationName = (id: string) => STATIONS.find((s) => s[0] === id)![1];
/** '서현행'에서 역 id를 찾는다 */
export function stationOf(text: string): Station {
  const name = text.match(/([가-힣]+)행/)?.[1];
  const found = STATIONS.find((s) => s[1] === name);
  if (!found) throw new Error(`귀가역을 읽지 못했다: ${text}`);
  return found[0];
}

type Raw = Record<string, Record<string, string | Record<string, string>> | string>;
const raw = JSON.parse(
  readFileSync(fileURLToPath(new URL('../../../data/lasttrains.json', import.meta.url)), 'utf8'),
) as Raw;

/** '24:08' → 1448 */
export function toMin(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  return h! * 60 + m!;
}

/** 원자료의 막차. 어느 묶음에도 없으면 null */
export function rawLast(hub: Hub, station: Station): number | null {
  const hubRaw = HUBS.find((h) => h[0] === hub)![2];
  const name = stationName(station);
  for (const [group, cells] of Object.entries(raw)) {
    if (typeof cells === 'string') continue;
    const found = group.startsWith('base')
      ? (cells[hubRaw] as Record<string, string> | undefined)?.[name]
      : (cells[`${hubRaw}|${name}`] as string | undefined);
    if (found) return toMin(found);
  }
  return null;
}

export type Blank = readonly [Hub, Station];
/** blanks에 적은 칸은 모르는 막차로 본다 (시험용 막차표) */
export const lastOf = (hub: Hub, station: Station, blanks: readonly Blank[] = []): number | null =>
  blanks.some(([h, s]) => h === hub && s === station) ? null : rawLast(hub, station);

export interface Row {
  hub: Hub;
  last: number | null;
  leave: number | null;
  rank: number | null;
  missing: Station[];
}

/** 순위 순서로 6곳. 한 명이라도 모르면 순위 없음 */
export function ranking(members: readonly Station[], walk: number, blanks: readonly Blank[] = []): Row[] {
  const rows = HUBS.map(([hub]): Row => {
    const lasts = members.map((s) => lastOf(hub, s, blanks));
    const missing = [...new Set(members.filter((_, i) => lasts[i] === null))];
    const last = missing.length ? null : Math.min(...(lasts as number[]));
    return { hub, last, leave: last === null ? null : last - walk - BUFFER, rank: null, missing };
  });
  for (const row of rows) {
    // 더 늦게 일어나는 동네가 몇 곳인지 세면 1, 1, 3 방식의 순위가 된다
    if (row.leave !== null) row.rank = 1 + rows.filter((o) => o.leave !== null && o.leave > row.leave!).length;
  }
  return [
    ...[1, 2, 3, 4, 5, 6].flatMap((rank) => rows.filter((r) => r.rank === rank)),
    ...rows.filter((r) => r.rank === null),
  ];
}

/** 1448 → '다음 날 00:08' */
export function clockText(min: number): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${min >= 1440 ? '다음 날 ' : ''}${two(Math.floor(min / 60) % 24)}:${two(min % 60)}`;
}
/** 화면 글자에서 시각을 모두 읽는다. '다음 날 00:08' → 1448 */
export function readTimes(text: string): number[] {
  return [...text.matchAll(/(다음 날\s*)?(\d{2}):(\d{2})/g)].map(
    (m) => (m[1] ? 1440 : 0) + Number(m[2]) * 60 + Number(m[3]),
  );
}

export type Bell = 'before' | 'soon' | 'now' | 'late';
export function bellOf(leave: number, last: number, walk: number, now: number): Bell {
  if (now > last - walk) return 'late';
  if (now >= leave) return 'now';
  return now >= leave - 10 ? 'soon' : 'before';
}
/** 종 상태마다 정해진 문구 */
export function bellText(leave: number, last: number, walk: number, now: number): string {
  switch (bellOf(leave, last, walk, now)) {
    case 'before': {
      const h = Math.floor((leave - now) / 60);
      const m = (leave - now) % 60;
      return `종까지 ${[h && `${h}시간`, m && `${m}분`].filter(Boolean).join(' ')}`;
    }
    case 'soon':
      return '곧 일어날 시간이에요';
    case 'now':
      return `지금 일어나세요. 막차 ${clockText(last)}`;
    case 'late':
      return '막차를 놓쳤을 수 있어요. 실제 운행을 확인하세요';
  }
}

/** 한국 시각의 순간. min은 영업일 00:00부터 센 분 */
export const koreaTime = (date: string, min: number, sec = 0) =>
  new Date(Date.parse(`${date}T00:00:00+09:00`) + (min * 60 + sec) * 1000);
/** 정해진 영업일 00:00부터 지난 분 */
export const minutesFrom = (date: string, now: number) =>
  Math.floor((now - Date.parse(`${date}T00:00:00+09:00`)) / 60_000);

/** 서버가 받아 주고 평일 시간표를 쓰는 가장 가까운 영업일 */
export function nearWeekday(now = Date.now()): string {
  for (let d = 0; ; d += 1) {
    // 04:00에 바뀌는 영업일 날짜를 UTC 칸에 넣어 요일을 읽는다
    const day = new Date(now + (5 + 24 * d) * 3_600_000);
    const date = day.toISOString().slice(0, 10);
    if (![0, 6].includes(day.getUTCDay()) && !['2026-12-25', '2027-01-01'].includes(date)) return date;
  }
}
