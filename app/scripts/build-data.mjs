// data/의 원본을 화면이 읽는 파일로 바꾼다. 결과 파일은 손으로 고치지 않는다 (명세 5번).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { HUBS, STATIONS } from '../src/contract/places.ts';

const at = (path) => new URL(path, import.meta.url);

export function toServiceMin(text) {
  const m = /^(\d{2}):([0-5]\d)$/.exec(text);
  const min = m ? Number(m[1]) * 60 + Number(m[2]) : NaN;
  // 막차가 21:00보다 이르면 24:10을 12:10으로 적은 것 같은 오타로 본다. 끝은 다음 날 03:59
  if (!(min >= 1260 && min < 1680)) throw new Error(`막차 시각이 잘못됐다: ${text}`);
  return min;
}

/** 같은 칸을 두 번 적으면 JSON.parse가 앞의 값을 말없이 버리므로 원문에서 먼저 찾는다 */
export function parseStrict(text) {
  const scopes = [];
  for (const [token, colon] of text.matchAll(/"(?:[^"\\]|\\.)*"(\s*:)?|[{}]/g)) {
    if (token === '{') scopes.push(new Set());
    else if (token === '}') scopes.pop();
    else if (colon) {
      const key = JSON.parse(token.slice(0, -colon.length));
      if (scopes.at(-1).has(key)) throw new Error(`같은 이름이 두 번 있다: ${key}`);
      scopes.at(-1).add(key);
    }
  }
  return JSON.parse(text);
}

function isRealDate(text) {
  const time = Date.parse(`${text}T00:00:00Z`);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text);
}

/** 값이 ''이거나 null이면 조회했지만 확인하지 못한 칸이다 */
export function buildTimetable(source) {
  const hubs = new Map(HUBS.map((h) => [h.sourceName, h.id]));
  const stations = new Map(STATIONS.map((s) => [s.name, s.id]));
  const last = Object.fromEntries(
    HUBS.map((h) => [h.id, Object.fromEntries(STATIONS.map((s) => [s.id, null]))]),
  );

  const unlisted = new Set(HUBS.flatMap((h) => STATIONS.map((s) => `${h.sourceName}|${s.name}`)));

  for (const [group, cells] of Object.entries(source)) {
    if (group === 'note') continue;
    if (group !== 'base5' && !/^extra\d*$/.test(group)) throw new Error(`모르는 묶음: ${group}`);
    const queriedOn = new RegExp(`(?:^|[\\s,.])${group}=(\\d{4}-\\d{2}-\\d{2})`).exec(source.note)?.[1];
    if (!queriedOn) throw new Error(`note에 ${group}의 조회일이 없다`);
    if (!isRealDate(queriedOn)) throw new Error(`없는 날짜다: ${group}=${queriedOn}`);
    const flat =
      group === 'base5'
        ? Object.entries(cells).flatMap(([h, row]) => Object.entries(row).map(([s, t]) => [h, s, t]))
        : Object.entries(cells).map(([key, t]) => [...key.split('|'), t]);
    for (const [h, s, text] of flat) {
      const hub = hubs.get(h);
      const station = stations.get(s);
      if (!hub || !station) throw new Error(`모르는 구간: ${group} ${h}|${s}`);
      if (!unlisted.delete(`${h}|${s}`)) throw new Error(`같은 구간이 두 번 있다: ${h}|${s}`);
      if (text === null || text === '') continue;
      last[hub][station] = { min: toServiceMin(text), queriedOn };
    }
  }
  return { table: { version: 'v1', dayType: 'weekday', last }, unlisted: [...unlisted] };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { table, unlisted } = buildTimetable(
    parseStrict(readFileSync(at('../../data/lasttrains.json'), 'utf8')),
  );
  if (unlisted.length > 0) {
    throw new Error(`원본에 없는 칸이 있다: ${unlisted.join(', ')}`);
  }
  const cells = Object.values(table.last).flatMap((row) => Object.values(row));
  mkdirSync(at('../public/data/'), { recursive: true });
  writeFileSync(at('../public/data/timetable.v1.json'), `${JSON.stringify(table, null, 1)}\n`);
  writeFileSync(
    at('../public/data/cut_rank.v1.json'),
    // Windows에서 받은 원본은 줄바꿈이 CRLF일 수 있다
    readFileSync(at('../../data/cut_rank.json'), 'utf8').replaceAll('\r\n', '\n'),
  );
  const known = cells.filter(Boolean).length;
  console.log(
    `막차표 ${cells.length}칸: 값 ${known}, 확인 안 됨 ${cells.length - known}`,
  );
}
