import { readFileSync } from 'node:fs';
import { describe, expect, test } from 'vitest';
import type { CutRankRow } from '@/contract/data';
import { EVENT_MIN_DIRECTIONS, KONKUK_DIRECTIONS } from '@/contract/konkuk';
import type { Timetable } from '@/contract/types';
import { compareEvent } from '@/core';
import {
  alternativesFor,
  cellsOf,
  EVENT_STARTS,
  konkukRows,
  leaveFromShop,
  onlyCells,
  parseLast,
  queryDates,
  sampleMembers,
  summarizeSeoul,
} from './report';
import {
  DEV_PACKAGES,
  FONT_PACKAGE,
  MATCHED_PERCENT,
  RUNTIME_PACKAGES,
  TIMETABLE_QUERIES,
} from './sources';

const app = new URL('../../', import.meta.url);
const json = <T>(path: string): T => JSON.parse(readFileSync(new URL(path, app), 'utf8')) as T;
const rows = json<CutRankRow[]>('public/data/cut_rank.v1.json');
const table = json<Timetable>('public/data/timetable.v1.json');

describe('S6', () => {
  test('AC-13 잘린 밤 3,203시간, 성남·수원 58%, 41행', () => {
    const s = summarizeSeoul(rows);
    expect(s.cut.length + s.late.length).toBe(41);
    expect(s.late).toHaveLength(5);
    expect(s.totalHours).toBe(3203);
    expect(s.topShare).toBe(58);
  });

  test('AC-13 행의 순서와 관계없이 잘린 밤이 큰 순서로 놓는다', () => {
    const { cut } = summarizeSeoul([...rows].reverse());
    expect(cut.map((r) => r.ph)).toEqual(cut.map((r) => r.ph).sort((a, b) => b - a));
    expect([cut[0]!.hub, cut[0]!.dir]).toEqual(['강남역', '성남']);
  });

  test('AC-13 값은 파일에서 계산한다', () => {
    const s = summarizeSeoul(rows.map((r) => ({ ...r, ph: r.dir === '성남' ? 10 : 0 })));
    expect(s).toMatchObject({ totalHours: 60, topShare: 100 });
  });

  test('AC-32 버스 안내는 강남 → 성남 한 행에만 붙는다', () => {
    const withBus = rows.filter((r) => alternativesFor(r).length > 0);
    expect(withBus.map((r) => `${r.hub}|${r.dir}`)).toEqual(['강남역|성남']);
  });

  test('리포트의 막차는 모두 막차표의 값과 같다', () => {
    for (const r of rows) {
      const cells = cellsOf([r]);
      expect(cells.length, `${r.hub} ${r.station}`).toBe(r.station.split('·').length);
      for (const c of cells) expect(table.last[c.hub][c.station]?.min).toBe(parseLast(r.last));
    }
  });
});

describe('S7', () => {
  const directions = konkukRows(rows).map((r) => ({ dir: r.dir, lastMin: parseLast(r.last) }));
  const members = sampleMembers(table);

  test('AC-14 예시 일행은 가게 A 기준 23:07, 23:10, 23:10에 나간다', () => {
    expect(members.map((m) => m.leaveMin)).toEqual([1387, 1390, 1390]);
  });

  test('AC-27 시작 후보는 21:00~23:30의 16개다', () => {
    expect(EVENT_STARTS).toHaveLength(16);
    expect([EVENT_STARTS[0], EVENT_STARTS.at(-1)]).toEqual([1260, 1410]);
  });

  test('AC-26 화면에 적는 나갈 시각이 core의 판정과 어긋나지 않는다', () => {
    expect(directions.map((d) => d.dir).sort()).toEqual([...KONKUK_DIRECTIONS].sort());
    for (const start of EVENT_STARTS) {
      const { selected } = compareEvent(start, directions, members);
      const mine = directions.filter((d) => leaveFromShop(d.lastMin!) >= selected.endMin);
      expect(selected.eligibleDirections.toSorted()).toEqual(mine.map((d) => d.dir).sort());
    }
    expect(EVENT_MIN_DIRECTIONS).toBe(6);
  });
});

describe('기준 안내와 출처', () => {
  test('막차를 읽을 수 없으면 추정하지 않는다', () => {
    expect(parseLast('24:09')).toBe(1449);
    for (const bad of ['', '미확인', '9:30', null, undefined]) expect(parseLast(bad)).toBeNull();
  });

  test('AC-22 리포트에 나온 칸의 조회일만 남긴다', () => {
    expect(queryDates(onlyCells(table, cellsOf(rows)))).toEqual(['2026-12-04', '2026-12-06']);
  });

  test('AC-22 S8의 조회일과 칸 수가 막차표와 같다', () => {
    expect(queryDates(table)).toEqual(TIMETABLE_QUERIES.map((q) => q.date));
    const cells = Object.values(table.last).flatMap((row) => Object.values(row));
    for (const q of TIMETABLE_QUERIES) {
      expect(cells.filter((c) => c?.queriedOn === q.date)).toHaveLength(q.cells);
    }
  });

  test('AC-22 막차를 확인한 이동의 비율은 원본에서 나온 값이다', () => {
    const pairs = json<[string, string, number][]>('../data/pairs_city.json');
    const all = pairs.reduce((sum, [, , n]) => sum + n, 0);
    const matched = rows.reduce((sum, r) => sum + r.inflow, 0);
    expect(Math.round((matched / all) * 100)).toBe(MATCHED_PERCENT);
  });

  test('AC-22 직접 쓰는 패키지를 모두 적고 라이선스가 설치된 파일과 같다', () => {
    const pkg = json<Record<'dependencies' | 'devDependencies', Record<string, string>>>('package.json');
    const names = (list: readonly { name: string }[]) => list.map((p) => p.name).sort();
    expect(names([...RUNTIME_PACKAGES, FONT_PACKAGE])).toEqual(Object.keys(pkg.dependencies).sort());
    expect(names(DEV_PACKAGES)).toEqual(Object.keys(pkg.devDependencies).sort());
    for (const p of [...RUNTIME_PACKAGES, FONT_PACKAGE, ...DEV_PACKAGES]) {
      expect(json<{ license: string }>(`node_modules/${p.name}/package.json`).license, p.name).toBe(
        p.license,
      );
    }
  });
});
