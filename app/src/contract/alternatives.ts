import type { HubId, StationId } from './types';

export interface Alternative {
  hub: HubId;
  station: StationId;
  text: string;
  /** 아직 적지 못했으면 null. 화면에서는 '출처 확인 중'으로 쓴다 */
  source: string | null;
  /** 조회일 'YYYY-MM-DD'. 기록이 없으면 null. 지어내지 않는다 */
  checkedOn: string | null;
}

/** 안내 문구로만 보여 준다. 지하철 순위에 넣지 않는다 (명세 5번) */
export const ALTERNATIVES: readonly Alternative[] = [
  {
    hub: 'gangnam',
    station: 'seohyeon',
    text: '1151번 버스 · 강남역에서 다음 날 00:00까지 출발 · 서현역까지 환승 없음',
    source: '경기버스정보',
    checkedOn: '2026-12-17',
  },
];
