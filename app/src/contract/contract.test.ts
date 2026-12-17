import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { usableBaseUrl } from '@/shared/publicUrl';
// @ts-expect-error 타입 선언이 없는 스크립트다
import { buildTimetable, parseStrict, toServiceMin } from '../../scripts/build-data.mjs';
import { isWeekdayService } from './calendar';
import { KONKUK_DIRECTIONS, KONKUK_SOURCE_HUB } from './konkuk';
import { makeHref, readMakeParams } from './links';
import { applyChange, parseParty, type Party } from './party';
import { HUBS, memberLabels, STATIONS } from './places';
import { serviceInstant } from './serviceDay';

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'));

describe('막차표 변환', () => {
  it('저장된 파일이 지금 원본에서 만든 것과 같고 원본의 값이 모두 들어 있다', () => {
    const source = read('../../../data/lasttrains.json');
    const { table, unlisted } = buildTimetable(source);
    expect(read('../../public/data/timetable.v1.json')).toEqual(table);

    const groups = Object.entries(source).filter(([k]) => k !== 'note') as [string, object][];
    const given = groups.flatMap(([k, v]) =>
      k === 'base5' ? Object.values(v).flatMap((row) => Object.values(row)) : Object.values(v),
    );
    const rows = Object.values(table.last) as object[];
    expect(rows).toHaveLength(HUBS.length);
    const cells = rows.flatMap((r) => Object.values(r));
    expect(cells).toHaveLength(90);
    expect(cells.filter(Boolean)).toHaveLength(given.filter(Boolean).length);
    expect(unlisted).toHaveLength(90 - given.length);
    expect(table.last.hongdae.sau).toEqual({ min: 1448, queriedOn: '2026-12-06' });
  });

  it('날짜가 다른 묶음을 나눠 읽고, 확인하지 못한 칸은 null로 둔다', () => {
    const { table, unlisted } = buildTimetable({
      note: 'extra=2026-12-06 조회, extra2=2026-12-17 조회',
      extra: { '홍대|사우': '24:08' },
      extra2: { '홍대|기흥': '23:10', '홍대|동탄': null },
    });
    expect(table.last.hongdae.giheung).toEqual({ min: 1390, queriedOn: '2026-12-17' });
    expect(table.last.hongdae.sau.queriedOn).toBe('2026-12-06');
    expect(table.last.hongdae.dongtan).toBeNull();
    // 조회했지만 확인하지 못한 칸과 아직 적지 않은 칸을 구분한다
    expect(unlisted).not.toContain('홍대|동탄');
    expect(unlisted).toContain('홍대|영통');
    expect(unlisted).toHaveLength(87);
  });

  it('모르는 역, 겹친 칸, 조회일 누락, 잘못된 시각은 실패한다', () => {
    const note = 'extra=2026-12-06, extra2=2026-12-17';
    expect(() => buildTimetable({ note, extra: { '홍대|강릉': '23:10' } })).toThrow('모르는 구간');
    expect(() =>
      buildTimetable({ note, extra: { '홍대|기흥': '23:10' }, extra2: { '홍대|기흥': '23:11' } }),
    ).toThrow('두 번');
    expect(() => buildTimetable({ note, extra3: {} })).toThrow('조회일');
    expect(() => buildTimetable({ note: 'extra=2026-99-99', extra: {} })).toThrow('없는 날짜');
    expect(() => buildTimetable({ note: 'extra=2026-02-30', extra: {} })).toThrow('없는 날짜');
    expect(() => parseStrict('{"extra":{"홍대|기흥":"23:10","홍대|기흥":"23:40"}}')).toThrow('두 번');
    expect(parseStrict('{"a":{"x":"1"},"b":{"x":"1"}}')).toEqual({ a: { x: '1' }, b: { x: '1' } });
    for (const bad of ['23:60', '3:10', '00:08', '12:10', '28:00']) {
      expect(() => toServiceMin(bad), bad).toThrow();
    }
  });
});

it('리포트 파일은 원본과 같고 건대 7방향이 기준 목록과 같다', () => {
  const rows: { hub: string; dir: string }[] = read('../../public/data/cut_rank.v1.json');
  expect(rows).toEqual(read('../../../data/cut_rank.json'));
  const dirs = rows.filter((r) => r.hub === KONKUK_SOURCE_HUB).map((r) => r.dir);
  expect(dirs.sort()).toEqual([...KONKUK_DIRECTIONS].sort());
});

it('S2 주소에서 가게와 번화가가 맞지 않으면 가게를 무시한다', () => {
  const parse = (href: string) => readMakeParams(new URL(href, 'http://x').searchParams);
  expect(parse(makeHref('konkuk', 'konkuk-a')).shop?.walkMin).toBe(6);
  expect(parse('/make?hub=hongdae&shop=konkuk-a')).toEqual({ hub: 'hongdae', shop: null });
  expect(parse('/make?hub=konkuk&shop=nope')).toEqual({ hub: 'konkuk', shop: null });
  expect(parse('/make?hub=nope')).toEqual({ hub: null, shop: null });
});

it('망가진 일행 저장값은 저장한 적 없는 것으로 본다', () => {
  expect(parseParty('{"members":["suwon","suwon"],"walkMin":0}')).toEqual({
    members: ['suwon', 'suwon'],
    walkMin: 0,
  });
  for (const bad of [
    null,
    '',
    'null',
    '{}',
    '{"members":["x"],"walkMin":5}',
    '{"members":["suwon"],"walkMin":31}',
    '{"members":["suwon","suwon","suwon","suwon","suwon"],"walkMin":5}',
  ]) {
    expect(parseParty(bad), String(bad)).toBeNull();
  }
});

it('범위를 벗어난 변경은 무시하고 지금 일행을 지킨다', () => {
  const full: Party = { members: ['suwon', 'suwon', 'sau', 'hanam'], walkMin: 30 };
  expect(applyChange(full, (p) => ({ ...p, members: [...p.members, 'daehwa'] }))).toBe(full);
  expect(applyChange(full, (p) => ({ ...p, walkMin: p.walkMin + 1 }))).toBe(full);
  expect(applyChange({ ...full, walkMin: 0 }, (p) => ({ ...p, walkMin: -1 })).walkMin).toBe(0);
  expect(applyChange(full, { members: [], walkMin: 5 })).toEqual({ members: [], walkMin: 5 });
});

it('같은 역이 둘이면 한 번만 적고 사람 수를 붙인다', () => {
  expect(memberLabels(['suwon', 'seohyeon', 'suwon'])).toEqual(['수원행 2명', '서현행']);
});

it('주말과 공휴일에는 평일 막차표를 믿지 않는다', () => {
  expect(STATIONS).toHaveLength(15);
  expect(isWeekdayService('2026-12-18')).toBe(true);
  for (const d of ['2026-12-19', '2026-12-20', '2026-12-25', '2027-01-01']) {
    expect(isWeekdayService(d), d).toBe(false);
  }
});

it('영업일의 분은 한국 시간 기준이다', () => {
  expect(new Date(serviceInstant('2026-12-18', 1441)).toISOString()).toBe(
    '2026-12-18T15:01:00.000Z',
  );
});

it('다른 휴대폰에서 열 수 없는 주소로는 QR을 만들지 않는다', () => {
  for (const bad of [undefined, '', 'abc', 'http://localhost:3000', 'http://127.0.0.1', 'ftp://x.y']) {
    expect(usableBaseUrl(bad), String(bad)).toBeNull();
  }
  expect(usableBaseUrl('https://samgyeong.example/')).toBe('https://samgyeong.example');
});
