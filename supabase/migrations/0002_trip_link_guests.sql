-- Trip-link guests: people join from a shared link before they have an account.
-- Each guest gets a secret token; only its SHA-256 hash is stored, in a table
-- no app user can read (RLS on, no policies). The API checks it with the
-- service connection.

alter table public.trips alter column created_by drop not null;

create table public.member_tokens (
  trip_member_id uuid primary key references public.trip_members (id) on delete cascade,
  token_hash text not null,
  created_at timestamptz not null default now()
);
alter table public.member_tokens enable row level security;

-- Each "get plans" run is a round; members vote on the latest one.
create table public.plan_rounds (
  trip_id uuid not null references public.trips (id) on delete cascade,
  round int not null,
  date_option_id text not null,
  summary jsonb not null,            -- {dates, cannotMake, warnings, provider}
  created_at timestamptz not null default now(),
  primary key (trip_id, round)
);
alter table public.plan_rounds enable row level security;
create policy plan_rounds_read on public.plan_rounds for select using (public.is_trip_member(trip_id));

-- Booking links per plan: {stay, flights: {JFK: url, ...}}.
alter table public.plans add column links jsonb not null default '{}';
