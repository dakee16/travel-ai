-- The organizer locks in one plan; everyone ticks off what they've booked.
-- Idempotent: the API also applies this itself on its first database call.

alter table public.trips add column if not exists chosen_plan_id uuid references public.plans (id) on delete set null;
alter table public.trips add column if not exists chosen_at timestamptz;

-- One "I booked it" per person per kind (their flight; the stay for the booker).
create unique index if not exists bookings_one_per_member_kind on public.bookings (trip_id, trip_member_id, kind);
