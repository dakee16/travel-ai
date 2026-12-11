-- Tragent schema v1. Money is stored as whole minor units (cents) plus a
-- 3-letter currency code, never as floats. Private budgets live only in
-- member_constraints, which only their owner can read.

create extension if not exists pgcrypto;

-- ── People ────────────────────────────────────────────────────────────────
create table public.users (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (length(display_name) between 1 and 60),
  phone text unique,
  whatsapp_opt_in boolean not null default false,
  home_airport char(3),
  created_at timestamptz not null default now()
);

-- Standing groups inside the Tragent app ("College friends", "Design team").
create table public.groups (
  id uuid primary key default gen_random_uuid(),
  name text not null check (length(name) between 1 and 80),
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now()
);

create table public.group_members (
  group_id uuid not null references public.groups (id) on delete cascade,
  user_id uuid not null references public.users (id) on delete cascade,
  role text not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (group_id, user_id)
);

-- ── Trips ─────────────────────────────────────────────────────────────────
create table public.trips (
  id uuid primary key default gen_random_uuid(),
  group_id uuid references public.groups (id) on delete set null,
  title text not null check (length(title) between 1 and 120),
  kind text not null default 'friends' check (kind in ('friends', 'offsite')),
  currency char(3) not null default 'USD',
  destination jsonb not null,        -- {name, airport, latitude, longitude, searchRadiusKm, dailyExtrasPerPerson}
  date_options jsonb not null,       -- [{id, start, end}]
  join_code text not null unique default encode(gen_random_bytes(6), 'hex'),
  status text not null default 'collecting'
    check (status in ('collecting', 'planning', 'voting', 'booked', 'traveling', 'done', 'cancelled')),
  created_by uuid not null references public.users (id),
  created_at timestamptz not null default now()
);

create table public.trip_members (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid references public.users (id) on delete set null, -- null for guests from the trip link
  display_name text not null check (length(display_name) between 1 and 60),
  role text not null default 'member' check (role in ('organizer', 'member')),
  joined_at timestamptz not null default now(),
  unique (trip_id, user_id)
);

-- PRIVATE: dates, budget, airport, must-haves. Readable only by its owner;
-- the planner reads it with the service role.
create table public.member_constraints (
  trip_member_id uuid primary key references public.trip_members (id) on delete cascade,
  date_option_ids text[] not null check (cardinality(date_option_ids) > 0),
  budget_minor bigint not null check (budget_minor > 0),
  budget_currency char(3) not null,
  origin char(3) not null check (origin ~ '^[A-Z]{3}$'),
  must_haves text[] not null default '{}',
  updated_at timestamptz not null default now()
);

-- ── Plans and votes ───────────────────────────────────────────────────────
create table public.plans (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  round int not null default 1,
  letter char(1) not null,
  role text not null check (role in ('value', 'best_fit', 'splurge', 'alternative')),
  facts jsonb not null,              -- PlanFacts: no names, no budgets
  why text not null,
  tradeoff text not null,
  written_by text not null check (written_by in ('model', 'template')),
  per_person_minor bigint not null,
  currency char(3) not null,
  prices_checked_at timestamptz not null,
  created_at timestamptz not null default now(),
  unique (trip_id, round, letter)
);

create table public.plan_items (
  id uuid primary key default gen_random_uuid(),
  plan_id uuid not null references public.plans (id) on delete cascade,
  kind text not null check (kind in ('flight', 'stay', 'activity')),
  provider text not null,
  provider_offer_id text,
  origin char(3),
  booking_url text not null,
  price_minor bigint not null,
  currency char(3) not null,
  details jsonb not null default '{}'
);

create table public.votes (
  trip_id uuid not null references public.trips (id) on delete cascade,
  trip_member_id uuid not null references public.trip_members (id) on delete cascade,
  plan_id uuid not null references public.plans (id) on delete cascade,
  voted_at timestamptz not null default now(),
  primary key (trip_id, trip_member_id)
);

-- ── Bookings and money ────────────────────────────────────────────────────
create table public.bookings (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  trip_member_id uuid references public.trip_members (id) on delete set null,
  kind text not null check (kind in ('flight', 'stay', 'activity', 'other')),
  status text not null default 'clicked' check (status in ('clicked', 'confirmed', 'cancelled')),
  confirmation_code text,
  flight_number text,
  starts_at timestamptz,
  ends_at timestamptz,
  details jsonb not null default '{}',
  created_at timestamptz not null default now()
);

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  payer_id uuid not null references public.trip_members (id),
  description text not null check (length(description) between 1 and 120),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  receipt_path text,
  created_by uuid references public.users (id),
  created_at timestamptz not null default now()
);

create table public.expense_shares (
  expense_id uuid not null references public.expenses (id) on delete cascade,
  trip_member_id uuid not null references public.trip_members (id),
  amount_minor bigint not null check (amount_minor >= 0),
  primary key (expense_id, trip_member_id)
);

create table public.settlements (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  from_member uuid not null references public.trip_members (id),
  to_member uuid not null references public.trip_members (id),
  amount_minor bigint not null check (amount_minor > 0),
  currency char(3) not null,
  method text check (method in ('venmo', 'paypal', 'cash_app', 'zelle', 'cash', 'other')),
  paid_at timestamptz,               -- null until the payer marks it paid
  confirmed_at timestamptz,          -- set when the receiver confirms
  created_at timestamptz not null default now(),
  check (from_member <> to_member)
);

-- ── Chat and calls ────────────────────────────────────────────────────────
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references public.trips (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  author_id uuid references public.users (id) on delete set null, -- null = Tragent
  kind text not null default 'text' check (kind in ('text', 'plans', 'vote', 'expense', 'alert', 'system', 'call_summary')),
  body text,
  payload jsonb not null default '{}',
  created_at timestamptz not null default now(),
  check ((trip_id is null) <> (group_id is null))
);

create table public.calls (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid references public.trips (id) on delete cascade,
  group_id uuid references public.groups (id) on delete cascade,
  livekit_room text not null unique,
  started_by uuid not null references public.users (id),
  assistant_joined boolean not null default false,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  check ((trip_id is null) <> (group_id is null))
);

create table public.call_summaries (
  call_id uuid primary key references public.calls (id) on delete cascade,
  summary text not null,
  decisions jsonb not null default '[]',
  action_items jsonb not null default '[]',
  created_at timestamptz not null default now()
);

-- ── Tracking ──────────────────────────────────────────────────────────────
create table public.watches (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  kind text not null check (kind in ('flight_status', 'price_drop', 'check_in', 'payment_due')),
  target jsonb not null,
  next_check_at timestamptz not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips (id) on delete cascade,
  watch_id uuid references public.watches (id) on delete set null,
  trip_member_id uuid references public.trip_members (id) on delete cascade, -- null = whole trip
  kind text not null,
  title text not null,
  body text not null,
  channels text[] not null default '{push}',
  sent_at timestamptz,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

-- ── Indexes ───────────────────────────────────────────────────────────────
create index on public.trip_members (trip_id);
create index on public.trip_members (user_id);
create index on public.plans (trip_id, round);
create index on public.expenses (trip_id);
create index on public.settlements (trip_id);
create index on public.messages (trip_id, created_at);
create index on public.messages (group_id, created_at);
create index on public.watches (next_check_at) where active;
create index on public.alerts (trip_member_id, created_at);

-- ── Access rules ──────────────────────────────────────────────────────────
create or replace function public.current_user_id() returns uuid
language sql stable as $$ select auth.uid() $$;

create or replace function public.is_trip_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = t and user_id = auth.uid())
$$;

create or replace function public.is_trip_organizer(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = t and user_id = auth.uid() and role = 'organizer')
$$;

create or replace function public.is_group_member(g uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from group_members where group_id = g and user_id = auth.uid())
$$;

create or replace function public.owns_trip_member(m uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where id = m and user_id = auth.uid())
$$;

create or replace function public.trip_of_expense(e uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select trip_id from expenses where id = e
$$;

create or replace function public.trip_of_plan(p uuid) returns uuid
language sql stable security definer set search_path = public as $$
  select trip_id from plans where id = p
$$;

alter table public.users enable row level security;
alter table public.groups enable row level security;
alter table public.group_members enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.member_constraints enable row level security;
alter table public.plans enable row level security;
alter table public.plan_items enable row level security;
alter table public.votes enable row level security;
alter table public.bookings enable row level security;
alter table public.expenses enable row level security;
alter table public.expense_shares enable row level security;
alter table public.settlements enable row level security;
alter table public.messages enable row level security;
alter table public.calls enable row level security;
alter table public.call_summaries enable row level security;
alter table public.watches enable row level security;
alter table public.alerts enable row level security;

-- Users: see yourself and people you travel with; edit only yourself.
create policy users_self on public.users for all using (id = auth.uid()) with check (id = auth.uid());
create policy users_travel_mates on public.users for select using (
  exists (
    select 1 from public.trip_members mine
    join public.trip_members theirs on theirs.trip_id = mine.trip_id
    where mine.user_id = auth.uid() and theirs.user_id = users.id
  )
);

-- Groups.
create policy groups_read on public.groups for select using (public.is_group_member(id) or created_by = auth.uid());
create policy groups_create on public.groups for insert with check (created_by = auth.uid());
create policy groups_rename on public.groups for update using (created_by = auth.uid());
create policy group_members_read on public.group_members for select using (public.is_group_member(group_id));
create policy group_members_add on public.group_members for insert with check (
  user_id = auth.uid() or exists (select 1 from public.groups g where g.id = group_id and g.created_by = auth.uid())
);
create policy group_members_leave on public.group_members for delete using (user_id = auth.uid());

-- Trips: members read; organizers edit. Joining by link goes through the API (service role).
create policy trips_read on public.trips for select using (public.is_trip_member(id) or created_by = auth.uid());
create policy trips_create on public.trips for insert with check (created_by = auth.uid());
create policy trips_edit on public.trips for update using (public.is_trip_organizer(id));
create policy trip_members_read on public.trip_members for select using (public.is_trip_member(trip_id));
create policy trip_members_rename_self on public.trip_members for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Private constraints: owner only. Not even the organizer can read them.
create policy constraints_owner on public.member_constraints for all
  using (public.owns_trip_member(trip_member_id))
  with check (public.owns_trip_member(trip_member_id));

-- Plans are written by the planner (service role) and read by members.
create policy plans_read on public.plans for select using (public.is_trip_member(trip_id));
create policy plan_items_read on public.plan_items for select using (public.is_trip_member(public.trip_of_plan(plan_id)));

-- Votes: members read all; each member casts and changes their own.
create policy votes_read on public.votes for select using (public.is_trip_member(trip_id));
create policy votes_cast on public.votes for insert with check (public.owns_trip_member(trip_member_id) and public.is_trip_member(trip_id));
create policy votes_change on public.votes for update using (public.owns_trip_member(trip_member_id));

-- Bookings: members read; each member records their own.
create policy bookings_read on public.bookings for select using (public.is_trip_member(trip_id));
create policy bookings_own on public.bookings for insert with check (public.owns_trip_member(trip_member_id));
create policy bookings_update_own on public.bookings for update using (public.owns_trip_member(trip_member_id));

-- Expenses: any member adds and reads; only the author edits or deletes.
create policy expenses_read on public.expenses for select using (public.is_trip_member(trip_id));
create policy expenses_add on public.expenses for insert with check (public.is_trip_member(trip_id) and created_by = auth.uid());
create policy expenses_edit on public.expenses for update using (created_by = auth.uid());
create policy expenses_delete on public.expenses for delete using (created_by = auth.uid());
create policy shares_read on public.expense_shares for select using (public.is_trip_member(public.trip_of_expense(expense_id)));
create policy shares_write on public.expense_shares for insert with check (
  exists (select 1 from public.expenses e where e.id = expense_id and e.created_by = auth.uid())
);

-- Settlements: members read; the payer marks paid, the receiver confirms.
create policy settlements_read on public.settlements for select using (public.is_trip_member(trip_id));
create policy settlements_update on public.settlements for update using (
  public.owns_trip_member(from_member) or public.owns_trip_member(to_member)
);

-- Chat: members of the trip or group.
create policy messages_read on public.messages for select using (
  (trip_id is not null and public.is_trip_member(trip_id)) or (group_id is not null and public.is_group_member(group_id))
);
create policy messages_send on public.messages for insert with check (
  author_id = auth.uid() and (
    (trip_id is not null and public.is_trip_member(trip_id)) or (group_id is not null and public.is_group_member(group_id))
  )
);

-- Calls.
create policy calls_read on public.calls for select using (
  (trip_id is not null and public.is_trip_member(trip_id)) or (group_id is not null and public.is_group_member(group_id))
);
create policy calls_start on public.calls for insert with check (
  started_by = auth.uid() and (
    (trip_id is not null and public.is_trip_member(trip_id)) or (group_id is not null and public.is_group_member(group_id))
  )
);
create policy call_summaries_read on public.call_summaries for select using (
  exists (
    select 1 from public.calls c where c.id = call_id and (
      (c.trip_id is not null and public.is_trip_member(c.trip_id)) or (c.group_id is not null and public.is_group_member(c.group_id))
    )
  )
);

-- Tracking: members read watches; alerts go to the whole trip or one member.
create policy watches_read on public.watches for select using (public.is_trip_member(trip_id));
create policy alerts_read on public.alerts for select using (
  public.is_trip_member(trip_id) and (trip_member_id is null or public.owns_trip_member(trip_member_id))
);
create policy alerts_mark_read on public.alerts for update using (public.owns_trip_member(trip_member_id));
