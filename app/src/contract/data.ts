import type { Timetable } from './types';

export const TIMETABLE_URL = '/data/timetable.v1.json';
export const CUT_RANK_URL = '/data/cut_rank.v1.json';

/** data/cut_rank.json의 한 행. hub와 dir은 원본 글자 그대로다 */
export interface CutRankRow {
  hub: string;
  dir: string;
  station: string;
  /** '23:34', 자정을 넘으면 '24:09' */
  last: string;
  /** 하루 평균 유입(건) */
  inflow: number;
  /** 자정까지 빈 시간(분) */
  cut: number;
  /** 잘린 밤(시간) */
  ph: number;
}

async function loadJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url} 응답 ${res.status}`);
  return (await res.json()) as T;
}

/** 화면은 막차표를 늘 이 함수로 읽는다. 판정용 테스트가 이 주소를 바꿔 끼운다 */
export const loadTimetable = () => loadJson<Timetable>(TIMETABLE_URL);
export const loadCutRank = () => loadJson<CutRankRow[]>(CUT_RANK_URL);
