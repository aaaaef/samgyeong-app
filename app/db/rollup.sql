with inserted as (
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
