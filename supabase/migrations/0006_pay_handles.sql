-- How each person likes to be paid back: {"venmo": "...", "paypal": "...", "cashapp": "..."}.
-- Tragent only builds pay links from these; it never moves money.
-- Idempotent: the API also applies this itself on its first database call.

alter table public.trip_members add column if not exists pay_handles jsonb not null default '{}';
