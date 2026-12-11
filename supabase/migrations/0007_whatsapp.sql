-- WhatsApp chats with Tragent.
-- wa_contacts: each person who messages Tragent (their WhatsApp user id and/or number).
-- trip_members.wa_contact_id: which trip member that chat is, plus reminder counts.
-- member_codes: one-time codes that connect a trip-link guest to WhatsApp, and back.
-- member_sessions: extra sign-in tokens, e.g. from a WhatsApp link to the trip page.
-- wa_seen: message ids already handled, because Meta can deliver a message twice.
-- Idempotent: the API also applies this itself on its first database call.

create table if not exists public.wa_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id text unique,
  phone text unique,
  profile_name text,
  state jsonb not null default '{}',
  last_inbound_at timestamptz,
  opted_out boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.wa_contacts enable row level security;

alter table public.trip_members add column if not exists wa_contact_id uuid references public.wa_contacts (id) on delete set null;
alter table public.trip_members add column if not exists wa_nudges int not null default 0;
alter table public.trip_members add column if not exists wa_nudged_at timestamptz;
create unique index if not exists trip_members_one_wa_per_trip on public.trip_members (trip_id, wa_contact_id);

create table if not exists public.member_codes (
  code text primary key,
  trip_member_id uuid not null references public.trip_members (id) on delete cascade,
  purpose text not null check (purpose in ('whatsapp', 'signin')),
  expires_at timestamptz not null
);
alter table public.member_codes enable row level security;

create table if not exists public.member_sessions (
  token_hash text primary key,
  trip_member_id uuid not null references public.trip_members (id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.member_sessions enable row level security;

create table if not exists public.wa_seen (
  message_id text primary key,
  seen_at timestamptz not null default now()
);
alter table public.wa_seen enable row level security;
