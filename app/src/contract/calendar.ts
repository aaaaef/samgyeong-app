import type { ServiceDate } from './types';

/**
 * 평일에 오는 공휴일. 본선 전후에 쓰는 기간만 적었다(2026-12 ~ 2027-01).
 * 그 뒤에도 서비스를 열어 두면 이 목록을 늘려야 한다.
 */
const HOLIDAYS: readonly ServiceDate[] = ['2026-12-25', '2027-01-01'];

/** 평일 막차표를 그대로 믿어도 되는 영업일인가. 아니면 안내를 띄우고 종을 켤 수 없게 한다 */
export function isWeekdayService(date: ServiceDate): boolean {
  const day = new Date(`${date}T00:00:00Z`).getUTCDay();
  return day !== 0 && day !== 6 && !HOLIDAYS.includes(date);
}

export const NOT_WEEKDAY_NOTICE =
  '오늘은 평일 시간표와 다를 수 있어요. 출발 전에 실제 막차를 확인하세요';
