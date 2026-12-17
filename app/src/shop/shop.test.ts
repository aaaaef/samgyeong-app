import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { BUFFER_MIN, findShop } from '@/contract/places';
import type { StationId, Timetable } from '@/contract/types';
import { newScanId, parseScans } from './scan';
import { seatRows, seatTimes } from './seat';
import { formulaText, timeText } from './words';

const table = JSON.parse(
  readFileSync(new URL('../../public/data/timetable.v1.json', import.meta.url), 'utf8'),
) as Timetable;
const A = findShop('konkuk-a')!;
const B = findShop('konkuk-b')!;
const trio: StationId[] = ['daehwa', 'bupyeong', 'seohyeon'];
const leaves = (r: ReturnType<typeof seatTimes>) => r!.members.map((m) => m.leaveMin);

describe('이 자리의 시각', () => {
  test('AC-09 같은 일행이 가게 A에서는 23:07, B에서는 23:03에 첫 종을 듣는다', () => {
    const a = seatTimes(A, trio, table)!;
    const b = seatTimes(B, trio, table)!;
    expect(leaves(a)).toEqual([1387, 1390, 1390]);
    expect(leaves(b)).toEqual([1383, 1386, 1386]);
    expect([timeText(a.groupLeaveMin!), timeText(b.groupLeaveMin!)]).toEqual(['23:07', '23:03']);
  });

  test('일행이 없으면 계산하지 않는다', () => {
    expect(seatTimes(A, [], table)).toBeNull();
  });

  test('먼저 일어나는 순서로 놓고 같은 역은 한 줄로 묶는다', () => {
    const r = seatTimes(A, ['seohyeon', 'suwon', 'suwon', 'daehwa'], table)!;
    expect(seatRows(r.members).map((m) => m.station)).toEqual(['suwon', 'daehwa', 'seohyeon']);
    // 원래 순서는 바꾸지 않는다
    expect(r.members.map((m) => m.index)).toEqual([0, 1, 2, 3]);
  });

  test('막차를 모르는 역은 추정하지 않고 맨 뒤에 둔다', () => {
    const holed = structuredClone(table);
    holed.last.konkuk.daehwa = null;
    const r = seatTimes(A, trio, holed)!;
    expect(r.groupLeaveMin).toBeNull();
    expect(r.missing).toEqual(['daehwa']);
    expect(seatRows(r.members).map((m) => [m.station, m.leaveMin])).toEqual([
      ['bupyeong', 1390],
      ['seohyeon', 1390],
      ['daehwa', null],
    ]);
  });
});

test('계산식은 명세의 글자와 같고 자정을 넘긴 막차는 다음 날로 쓴다', () => {
  expect(formulaText(1408, 6, BUFFER_MIN)).toBe('막차 23:28 − 도보 6분 − 여유 15분');
  expect(formulaText(1449, 6, BUFFER_MIN)).toBe('막차 다음 날 00:09 − 도보 6분 − 여유 15분');
});

describe('scanId', () => {
  afterEach(() => vi.unstubAllGlobals());
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  test('randomUUID가 없는 주소에서도 같은 모양으로 만든다', () => {
    expect(newScanId()).toMatch(UUID);
    const real = globalThis.crypto;
    vi.stubGlobal('crypto', { getRandomValues: (b: Uint8Array<ArrayBuffer>) => real.getRandomValues(b) });
    const ids = [newScanId(), newScanId()];
    for (const id of ids) expect(id).toMatch(UUID);
    expect(ids[0]).not.toBe(ids[1]);
  });

  test('망가진 저장값은 없는 것으로 본다', () => {
    for (const raw of [null, '', '{', 'null', '[]', '3']) expect(parseScans(raw)).toEqual({});
    expect(parseScans('{"konkuk-a":"x","konkuk-b":3}')).toEqual({ 'konkuk-a': 'x' });
  });
});
