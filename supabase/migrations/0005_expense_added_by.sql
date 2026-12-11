-- Who added each expense (can differ from who paid), so they can delete it.
-- Guests have no account, so this points at their trip membership.
-- Idempotent: the API also applies this itself on its first database call.

alter table public.expenses add column if not exists added_by uuid references public.trip_members (id) on delete set null;
