import type { ReportArea, ReportResponse } from '@/contract/api';
import { SHOPS } from '@/contract/places';
import { serviceInstant } from '@/contract/serviceDay';
import type { HubId, RegionId, ServiceDate } from '@/contract/types';
import { serviceClock } from '@/core';
import { query } from './db';
import { addDays, kstIso, SERVICE_DAY_START_MIN } from './time';

const DAYS = 28;
/** 이보다 적으면 숫자를 내보내지 않는다 */
const MIN_COUNT = 10;

export const isReportArea = (v: string): v is ReportArea => v === 'seoul' || v === 'konkuk';

/** A5. 오늘을 포함한 최근 28개 영업일에 앱에서 모은 기록 */
export async function loadReport(area: ReportArea): Promise<ReportResponse> {
  const now = new Date();
  const to = serviceClock(now).serviceDate;
  const from = addDays(to, 1 - DAYS);
  const [returns, qrScans] = await Promise.all([
    query<{ hub: HubId; region: RegionId; n: number }>(
      `select hub, region, sum(n)::int as n from report_rollup
       where service_date between $1 and $2 and ($3::text is null or hub = $3)
       group by hub, region order by hub, region`,
      [from, to, area === 'konkuk' ? 'konkuk' : null],
    ),
    area === 'konkuk' ? countScans('konkuk', from, to) : null,
  ]);
  return {
    area,
    updatedAt: kstIso(now),
    returns: returns.map(({ hub, region, n }) =>
      n < MIN_COUNT ? { hub, region, n: null, few: true } : { hub, region, n, few: false },
    ),
    qrScans,
  };
}

/** from 영업일이 시작할 때부터 to 영업일이 끝날 때(다음 날 04:00)까지. 끝 시각은 넣지 않는다 */
async function countScans(
  hub: HubId,
  from: ServiceDate,
  to: ServiceDate,
): Promise<{ real: number; demo: number }> {
  const dayStart = (date: ServiceDate) => new Date(serviceInstant(date, SERVICE_DAY_START_MIN));
  const shops = SHOPS.filter((s) => s.hub === hub).map((s) => s.id);
  const [row] = await query<{ real: number; demo: number }>(
    `select count(*) filter (where not is_demo)::int as real,
            count(*) filter (where is_demo)::int as demo
     from qr_events where shop_id = any($1) and created_at >= $2 and created_at < $3`,
    [shops, dayStart(from), dayStart(addDays(to, 1))],
  );
  return row!;
}
