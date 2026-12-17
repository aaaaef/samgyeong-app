import { serviceInstant } from '@/contract/serviceDay';
import type { ServiceDate } from '@/contract/types';
import { serviceClock } from '@/core';

const DAY_MS = 86_400_000;
/** 영업일이 시작하는 04:00 */
export const SERVICE_DAY_START_MIN = 240;
/** 일반 통행첩이 만료되는 다음 날 06:00 */
const CLOSE_MIN = 1440 + 360;

/** 실제로 있는 'YYYY-MM-DD'인가. 2026-02-30은 아니다 */
export function isServiceDate(v: unknown): v is ServiceDate {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const ms = Date.parse(`${v}T00:00:00Z`);
  return !Number.isNaN(ms) && new Date(ms).toISOString().startsWith(v);
}

export const addDays = (date: ServiceDate, days: number): ServiceDate =>
  new Date(Date.parse(`${date}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10);

/** 영업일 다음 날 06:00(한국 시간) */
export const serviceDayClose = (date: ServiceDate): Date => new Date(serviceInstant(date, CLOSE_MIN));

/** 새 요청을 받는 영업일인가: 실제 영업일 기준 -1~+7일이고 다음 날 06:00이 지나지 않음 (명세 A1) */
export function acceptsServiceDate(date: ServiceDate, now: Date): boolean {
  const today = serviceClock(now).serviceDate;
  return date >= addDays(today, -1) && date <= addDays(today, 7) && now < serviceDayClose(date);
}

/** 한국 시간으로 쓴 ISO 8601. 예: 2026-12-19T23:10:00.000+09:00 */
export const kstIso = (at: Date): string =>
  new Date(at.getTime() + 9 * 3_600_000).toISOString().replace('Z', '+09:00');
