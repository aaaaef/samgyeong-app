create table bell_pushes (
  endpoint text primary key check (length(endpoint) <= 2000),
  p256dh   text not null,
  auth     text not null,
  ring_at  timestamptz not null
);
create index bell_pushes_ring_at on bell_pushes (ring_at);
