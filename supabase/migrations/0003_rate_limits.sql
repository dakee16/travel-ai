-- Request counters for rate limits: one row per key per time window
-- (e.g. "plans:trip:<id>" for the hour starting 14:00). Only the API's
-- service connection touches it: RLS on, no policies.
-- Idempotent: the API also runs this itself if the table is missing.

create table if not exists public.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits int not null default 1,
  primary key (key, window_start)
);
alter table public.rate_limits enable row level security;
create index if not exists rate_limits_window_start_idx on public.rate_limits (window_start);
