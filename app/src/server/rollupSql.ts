/** app/db/rollup.sql과 같은 문장. 배포본에서 파일을 찾지 못하는 일이 없게 코드에 둔다. 검사가 둘을 대조한다 */
export const ROLLUP_SQL = `with inserted as (
  insert into return_records (idempotency_key, service_date, hub, region, leave_slot)
  values ($1, $2, $3, $4, $5)
  on conflict (idempotency_key) do nothing
  returning service_date, hub, region, leave_slot
)
insert into report_rollup (service_date, hub, region, leave_slot, n)
select service_date, hub, region, leave_slot, 1
from inserted
on conflict (service_date, hub, region, leave_slot)
do update set n = report_rollup.n + excluded.n;
`;
