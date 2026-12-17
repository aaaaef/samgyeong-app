import type { HubId, RegionId, StationId } from './types';

// 막차표 변환 스크립트가 Node에서 바로 읽으므로, 이 파일에서는 타입만 import한다.

/** 이 순서가 순위가 같을 때의 표시 순서다 (명세 2번) */
export const HUBS: readonly { id: HubId; name: string; sourceName: string }[] = [
  { id: 'hongdae', name: '홍대입구', sourceName: '홍대' },
  { id: 'jongno3ga', name: '종로3가', sourceName: '종로3가' },
  { id: 'euljiro3ga', name: '을지로3가', sourceName: '을지로' },
  { id: 'gangnam', name: '강남', sourceName: '강남역' },
  { id: 'seongsu', name: '성수', sourceName: '성수' },
  { id: 'konkuk', name: '건대입구', sourceName: '건대' },
];

export const STATIONS: readonly { id: StationId; name: string; region: RegionId }[] = [
  { id: 'daehwa', name: '대화', region: 'goyang' },
  { id: 'suwon', name: '수원', region: 'suwon' },
  { id: 'bupyeong', name: '부평', region: 'incheon_bupyeong' },
  { id: 'uijeongbu', name: '의정부', region: 'uijeongbu' },
  { id: 'seohyeon', name: '서현', region: 'seongnam' },
  { id: 'suji', name: '수지구청', region: 'yongin' },
  { id: 'giheung', name: '기흥', region: 'yongin' },
  { id: 'dongtan', name: '동탄', region: 'hwaseong' },
  { id: 'yeongtong', name: '영통', region: 'suwon' },
  { id: 'bucheon', name: '부천', region: 'bucheon' },
  { id: 'geomam', name: '검암', region: 'incheon_seohae' },
  { id: 'unjeong', name: '운정', region: 'paju' },
  { id: 'sau', name: '사우', region: 'gimpo' },
  { id: 'donong', name: '도농', region: 'namyangju' },
  { id: 'hanam', name: '하남검단산', region: 'hanam' },
];

export const REGION_NAMES: Readonly<Record<RegionId, string>> = {
  goyang: '고양',
  suwon: '수원',
  incheon_bupyeong: '인천 부평',
  uijeongbu: '의정부',
  seongnam: '성남',
  yongin: '용인',
  hwaseong: '화성',
  bucheon: '부천',
  incheon_seohae: '인천 서해·검단',
  paju: '파주',
  gimpo: '김포',
  namyangju: '남양주',
  hanam: '하남',
};

export interface Shop {
  id: string;
  /** 지어낸 이름이다. 화면에 늘 '시연용'이 붙어 있어야 한다 */
  name: string;
  hub: HubId;
  walkMin: number;
}

export const SHOPS: readonly Shop[] = [
  { id: 'konkuk-a', name: '청춘포차 (시연용)', hub: 'konkuk', walkMin: 6 },
  { id: 'konkuk-b', name: '달빛식당 (시연용)', hub: 'konkuk', walkMin: 10 },
];

export const BUFFER_MIN = 15;
export const WALK_DEFAULT = 5;
export const WALK_MIN = 0;
export const WALK_MAX = 30;
export const MAX_MEMBERS = 4;

export const isHubId = (v: unknown): v is HubId => HUBS.some((h) => h.id === v);
export const isStationId = (v: unknown): v is StationId => STATIONS.some((s) => s.id === v);
export const findShop = (id: unknown): Shop | null => SHOPS.find((s) => s.id === id) ?? null;
export const hubName = (id: HubId): string => HUBS.find((h) => h.id === id)!.name;
export const stationName = (id: StationId): string => STATIONS.find((s) => s.id === id)!.name;
/** 이름 대신 쓰는 말. 입력 순서대로 '서현행', 같은 역이 둘이면 '수원행 2명' */
export const memberLabels = (stations: readonly StationId[]): string[] =>
  [...new Set(stations)].map((id) => {
    const n = stations.filter((s) => s === id).length;
    return `${stationName(id)}행${n > 1 ? ` ${n}명` : ''}`;
  });
export const stationRegion = (id: StationId): RegionId =>
  STATIONS.find((s) => s.id === id)!.region;
