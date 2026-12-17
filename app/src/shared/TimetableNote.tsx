import { isWeekdayService, NOT_WEEKDAY_NOTICE } from '@/contract/calendar';
import type { ServiceDate, Timetable } from '@/contract/types';

interface Props {
  table: Timetable;
  /** 이 화면이 다루는 영업일. 시연 모드이거나 날짜와 상관없는 화면이면 null */
  serviceDate: ServiceDate | null;
}

/** 시각이 나오는 화면에 붙이는 기준 안내. 주말과 공휴일에는 주의 문구를 더한다 */
export function TimetableNote({ table, serviceDate }: Props) {
  const dates = new Set(
    Object.values(table.last).flatMap((row) => Object.values(row).flatMap((c) => c?.queriedOn ?? [])),
  );
  return (
    <div className="timetable-note" data-testid="timetable-note">
      <p>평일 지하철 막차 기준 · 조회일 {[...dates].sort().join(', ')}</p>
      {serviceDate && !isWeekdayService(serviceDate) && <p role="note">{NOT_WEEKDAY_NOTICE}</p>}
    </div>
  );
}
