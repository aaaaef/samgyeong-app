// 명세 3번을 그대로 옮긴 것. 바꾸려면 명세를 먼저 고친다.

export type HubId = 'hongdae' | 'jongno3ga' | 'euljiro3ga' | 'gangnam' | 'seongsu' | 'konkuk';
export type StationId =
  | 'daehwa' | 'suwon' | 'bupyeong' | 'uijeongbu' | 'seohyeon'
  | 'suji' | 'giheung' | 'dongtan' | 'yeongtong' | 'bucheon'
  | 'geomam' | 'unjeong' | 'sau' | 'donong' | 'hanam';
export type RegionId =
  | 'goyang' | 'suwon' | 'incheon_bupyeong' | 'uijeongbu' | 'seongnam'
  | 'yongin' | 'hwaseong' | 'bucheon' | 'incheon_seohae' | 'paju'
  | 'gimpo' | 'namyangju' | 'hanam';

/** 영업일 날짜 00:00부터 센 분. 다음 날 00:08은 1448 */
export type ServiceMin = number;
/** 'YYYY-MM-DD', 한국 시간 */
export type ServiceDate = string;

export interface Timetable {
  version: string;                 // 예: 'v1'
  dayType: 'weekday';
  last: Record<HubId, Record<StationId, { min: ServiceMin; queriedOn: string } | null>>;
}

export interface RankInput {
  members: StationId[];            // 1~4명. 같은 역이 여러 번 나올 수 있다
  walkMin: number;                 // 정수 0~30
  bufferMin: number;               // 정수. 앱에서는 늘 15
}

export interface MemberTime {
  index: number;                   // members에서의 위치
  station: StationId;
  lastMin: ServiceMin | null;
  leaveMin: ServiceMin | null;     // lastMin - walkMin - bufferMin
}

export interface HubResult {
  hub: HubId;
  members: MemberTime[];           // 입력 순서 그대로
  groupLeaveMin: ServiceMin | null; // 한 명이라도 모르면 null
  groupLastMin: ServiceMin | null;  // 가장 이른 막차. 한 명이라도 모르면 null
  firstLeavers: number[];          // 가장 먼저 일어나는 사람의 index. 모르면 []
  missing: StationId[];            // 막차를 모르는 역, 중복 없음
  rank: number | null;             // 1, 1, 3 방식. 모르면 null
}

export interface ChangeReason {
  from: HubId;                     // 이전 1위
  to: HubId;                       // 새 1위
  station: StationId;              // 이전 1위를 끌어내린 사람의 귀가역
  fromLastMin: ServiceMin;         // 이전 1위 동네에서 그 사람의 막차
  gainMin: number;                 // 새 1위가 이전 1위보다 긴 분
}

/** S7의 방향은 cut_rank.json의 건대 7행, 일행은 시연용 3명이다. */
export interface EventResult {
  startMin: ServiceMin;
  endMin: ServiceMin;
  eligibleDirections: string[];
  eligibleMemberIndices: number[];
}

export interface EventComparison {
  /** ok: 추천 있음, no_candidate: 자료는 완전하지만 조건에 맞는 시각 없음, incomplete: 막차 자료가 불완전함 */
  status: 'ok' | 'no_candidate' | 'incomplete';
  selected: EventResult;             // status와 관계없이 확인된 방향만 센 결과
  recommended: EventResult | null;   // status가 'ok'일 때만 값이 있다
  problemDirections: string[];       // 누락·중복·미확인 방향. 'incomplete'가 아니면 []
}

export type BellState = 'before' | 'soon' | 'now' | 'late';

export interface Pass {
  token: string;
  hub: HubId;
  shopId: string | null;
  serviceDate: ServiceDate;
  walkMin: number;
  bufferMin: number;
  members: { station: StationId; lastMin: ServiceMin; leaveMin: ServiceMin }[];
  groupLeaveMin: ServiceMin;
  isDemo: boolean;
  expiresAt: string;               // ISO 8601
}

export type ApiErrorCode =
  | 'invalid_input' | 'unknown_route' | 'not_found' | 'expired' | 'key_reused' | 'unavailable';
export interface ApiError { error: { code: ApiErrorCode; message: string } }

/** app/src/core/index.ts가 내보내는 함수 */
export interface Core {
  rankHubs(input: RankInput, table: Timetable): HubResult[];
  explainChange(prev: HubResult[], next: HubResult[]): ChangeReason | null;
  compareEvent(startMin: ServiceMin, directions: { dir: string; lastMin: ServiceMin | null }[], members: MemberTime[]): EventComparison;
  bellState(leaveMin: ServiceMin, lastMin: ServiceMin, walkMin: number, nowMin: ServiceMin): BellState;
  serviceClock(now: Date): { serviceDate: ServiceDate; nowMin: ServiceMin };
  minutesSince(serviceDate: ServiceDate, now: Date): ServiceMin;
  formatMin(min: ServiceMin): { text: string; nextDay: boolean };
}
