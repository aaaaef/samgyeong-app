create table passes (
  id              bigint generated always as identity primary key,
  token           text not null unique check (length(token) = 22),
  idempotency_key uuid not null unique,
  hub             text not null check (hub in ('hongdae','jongno3ga','euljiro3ga','gangnam','seongsu','konkuk')),
  shop_id         text,
  service_date    date not null,
  walk_min        smallint not null check (walk_min between 0 and 30),
  buffer_min      smallint not null default 15,
  members         jsonb not null check (jsonb_array_length(members) between 1 and 4),
  group_leave_min smallint not null,
  is_demo         boolean not null default false,
  expires_at      timestamptz not null,
  created_at      timestamptz not null default now()
);
create index passes_expires_idx on passes (expires_at);

create table return_records (
  id              bigint generated always as identity primary key,
  idempotency_key uuid not null unique,
  service_date    date not null,
  hub             text not null check (hub in ('hongdae','jongno3ga','euljiro3ga','gangnam','seongsu','konkuk')),
  region          text not null,
  leave_slot      smallint not null check (leave_slot between 1020 and 1680 and leave_slot % 10 = 0)
);
create index return_records_service_date_idx on return_records (service_date);

create table qr_events (
  scan_id    uuid primary key,
  shop_id    text not null,
  is_demo    boolean not null default false,
  created_at timestamptz not null default now()
);

create table report_rollup (
  service_date date not null,
  hub          text not null,
  region       text not null,
  leave_slot   smallint not null,
  n            integer not null,
  primary key (service_date, hub, region, leave_slot)
);
