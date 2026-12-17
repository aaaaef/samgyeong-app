import type { ServiceDate, ServiceMin } from './types';

// 서버와 화면이 함께 쓴다. 훅을 넣지 않는다. 화면용 시각은 clock.ts에 있다.

/** 시연 모드의 영업일. 서버도 시연 요청에는 이 날짜만 받는다 (명세 A1) */
export const DEMO_SERVICE_DATE: ServiceDate = '2026-12-18';
export const DEMO_START_MIN: ServiceMin = 1120; // 18:40

/** 영업일 00:00(한국 시간)부터 min분이 지난 순간 */
export const serviceInstant = (date: ServiceDate, min: ServiceMin): number =>
  Date.parse(`${date}T00:00:00+09:00`) + min * 60_000;
