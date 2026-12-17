import type { ServiceMin, StationId } from './types';

/** 건대 행사 비교의 기준 7방향 (명세 C6). problemDirections도 이 순서로 돌려준다 */
export const KONKUK_DIRECTIONS = [
  '성남',
  '남양주',
  '수원',
  '고양',
  '의정부',
  '인천 부평',
  '하남',
] as const;

/** cut_rank.v1.json에서 건대 행을 고르는 값 */
export const KONKUK_SOURCE_HUB = '건대';

export const EVENT_SHOP_ID = 'konkuk-a';
export const EVENT_SAMPLE_MEMBERS: readonly StationId[] = ['daehwa', 'bupyeong', 'seohyeon'];
export const EVENT_DURATION_MIN = 20;
export const EVENT_FIRST_START: ServiceMin = 1260; // 21:00
export const EVENT_LAST_START: ServiceMin = 1410; // 23:30
export const EVENT_STEP_MIN = 10;
export const EVENT_DEFAULT_START: ServiceMin = 1380; // 23:00
/** 시연 목표: 7방향 중 6개 이상 */
export const EVENT_MIN_DIRECTIONS = 6;
