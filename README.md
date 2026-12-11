# Tragent

An AI travel agent for group trips. Everyone answers privately (dates, budget, home airport, must-haves), Tragent returns 3 plans with the reasoning and trade-offs, people vote, then book through links. Later it tracks the trip and settles who owes whom.

What works today: the **trip link website** (start a trip, share the link, friends join and answer privately, the organizer gets 3 plans, everyone votes, the organizer locks one in, and everyone books their part from filled-in links), the **API** behind it, and the **planner**. It runs on sample fares until a Duffel key is added, and writes plan explanations with Claude when an Anthropic key is added.

## Try it locally

Needs Node 22+ and pnpm 10.

```bash
pnpm install
pnpm dev:api       # API on http://localhost:8787
pnpm dev:web       # website on http://localhost:3000
pnpm demo          # prints plans for the sample Cancún trip
pnpm test          # all tests
pnpm typecheck
```

Copy `.env.example` to `.env` for real data: `DUFFEL_ACCESS_TOKEN` (flights and stays), `ANTHROPIC_API_KEY` (plan explanations), `DATABASE_URL` (Supabase). Without them everything runs on sample data in memory.

## Deploy

Two Vercel projects from this repo.

**API** (`apps/api`, preset Hono). Leave Build and Output Settings alone: `apps/api/vercel.json` runs `pnpm run build`, which type-checks and bundles the API into `dist/index.js`. Environment variables:

- `DATABASE_URL`: Supabase **Transaction pooler** connection string. Without it, trips live in memory and vanish when Vercel restarts the function.
- `ANTHROPIC_API_KEY`, `DUFFEL_ACCESS_TOKEN`: optional, for real plans. A `duffel_test_` token gives Duffel's test airline (not real fares); a live token needs Duffel's "Go live" verification.
- `TRAGENT_MAX_PLAN_RUNS_PER_DAY`: optional, default 200. Caps planner runs across everyone per day, which caps Claude and Duffel spend.
- `ALLOWED_ORIGINS`: the website's address, e.g. `https://travel-web-xxxx.vercel.app`, so only it can call the API from a browser. Comma-separate several; `*` matches one name part, so `https://travel-web-*.vercel.app` also allows Vercel preview links. A blocked site shows up in the API's Vercel logs as "CORS: blocked a browser request from …" with the exact address to add.

- WhatsApp (optional; see "WhatsApp" below): `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, plus `CRON_SECRET` for daily reminders. `WEB_URL` (the website's address) is optional: without it, links in messages use the first `https://` address in `ALLOWED_ORIGINS`.

`/health` shows which store, fare source and writer are active, and whether WhatsApp is on. When Duffel errors or finds nothing (its test mode has no hotels near real places), the planner uses sample data for that part, and the plans page says which prices are samples.

**Website** (`apps/web`, preset Next.js). One environment variable: `NEXT_PUBLIC_API_URL` = the API's address, e.g. `https://travel-api-xxxx.vercel.app`, for Production and Preview. It is built into the site, so redeploy after changing it; a Vercel build without it stops with a message saying so.

Why the API is bundled: Vercel's own TypeScript check doesn't follow pnpm's symlinks in a monorepo and reports wrong type errors, so we hand it plain JavaScript and do the type check ourselves.

## Set up the database (Supabase)

1. Create a Supabase project.
2. In **Connect**, copy the **Session pooler** string and run the migrations from your machine:
   ```bash
   DATABASE_URL="postgresql://...:5432/postgres" pnpm db:migrate
   ```
3. Copy the **Transaction pooler** string (port 6543) into the API's `DATABASE_URL` on Vercel and redeploy. `/health` should say `"ok":true` and `"store":"postgres"`.

Migrations from `0003` on are idempotent, and the API applies them itself on its first database call (`AUTO_MIGRATIONS` in `apps/api/src/pgStore.ts`), so new deploys don't wait on anyone running SQL. Only `0001` and `0002` need running by hand, once.

## What's here

| Path | What it does |
|---|---|
| `apps/web` | Next.js trip link: landing page with "Start a trip", and `/t/<code>` where people join, answer privately, see plans and vote. Dark liquid-glass styling from `packages/ui`. |
| `apps/api` | Hono API. `src/index.ts` is the Vercel entry, `src/routes.ts` the routes, `src/pgStore.ts` the Supabase store, `src/store.ts` the in-memory one. |
| `packages/agent` | The planner. Picks the dates most people can make, searches flights from every home airport and stays that sleep the group, scores combos against each person's private budget and must-haves, and picks **value / best fit / splurge**. |
| `packages/agent/src/writer` | Writes each plan's "why" and "trade-off". Claude when a key is set, a template otherwise. A checker rejects any price, time or number that isn't in the facts. |
| `packages/agent/src/providers` | `MockProvider` (sample data) and `DuffelProvider` (real flights and stays). |
| `packages/shared` | Money in whole cents, dates, trip/member schemas, expense splitting and "fewest payments" settling. |
| `packages/db` | Migration runner (`pnpm db:migrate`), connection settings, and an in-process Postgres for tests. |
| `supabase/migrations` | The database: 21 tables with row-level security. |
| `packages/ui` | Design tokens: colours, glass, radius, type. |

## Rules the code enforces

- **Budgets stay private.** The model only sees plan facts (no names, no budgets), the API returns your budget only to you, and the database lets each person read only their own.
- **Guests prove who they are.** Joining from the link gives each person a secret token kept in their browser. Only its SHA-256 hash is stored, in a table no app user can read. Changing answers, voting and adding expenses need it; only the organizer can run the planner.
- **Code does the maths, the model does the words.** Every price comes from the provider and our own arithmetic.
- **Money is exact.** Whole cents, remainders shared out fairly, balances always add to zero.
- **No holding money.** Expenses produce "who pays whom"; Tragent never touches funds.

## Limits

Counted per network (IP), per person or per trip in fixed windows, stored in Postgres (`rate_limits`) or memory. Over a limit, the API answers 429 with a `Retry-After` header and a message like "Try again in 12 minutes."

| Action | Limit |
|---|---|
| Start a trip | 10 per hour, 30 per day per network |
| Join a trip | 30 per hour per network, 40 per hour per trip |
| Save answers | 30 per hour per person |
| Vote | 60 per hour per person |
| Add an expense | 60 per hour per person |
| Get plans | 5 per hour and 15 per day per trip, 20 per day per network, 200 per day in total |

Change them in `apps/api/src/limits.ts`. Reading a trip or its plans isn't limited.

## WhatsApp

Friends can join, answer, see plans, vote and get what to book in a one-on-one chat with Tragent (Meta's WhatsApp Cloud API). The trip page has **Continue on WhatsApp** (connects your chat with a one-time code) and **Join on WhatsApp**. In the chat, people can type HELP, STATUS, PLANS, CHANGE, BOOK, TRIP (a one-time sign-in link to the trip page), SWITCH and STOP. It only talks about trips: Meta's rules bar general-purpose AI chatbots.

- **Messages** go to everyone connected when plans are made, when the organizer locks one in, and to the organizer when everyone has answered.
- **Reminders** run daily at 16:00 UTC (`vercel.json` cron → `/cron/nudges`, protected by `CRON_SECRET`): people who haven't answered or voted get at most one a day and three per trip. STOP turns them off.
- **The 24-hour rule:** Meta allows free-form messages for 24 hours after someone's last message. After that only an approved template can start a conversation. Set `WHATSAPP_TEMPLATE` to its name (and `WHATSAPP_TEMPLATE_LANGUAGE`, default `en_US`); its body takes 3 values: {{1}} first name, {{2}} trip name, {{3}} the news. Without a template, people outside the window are skipped.
- **Local testing:** `WHATSAPP_DEV=1` turns the chat on with messages printed to the API's console instead of sent; post Meta-style payloads to `/webhooks/whatsapp`.

## API

`:ref` is the trip's link code or id. "Token" means `Authorization: Bearer <token>` from creating or joining.

| Method | Path | Token | |
|---|---|---|---|
| POST | `/trips` | | Start a trip; returns the link code and the organizer's token |
| GET | `/trips/:ref` | | Public view: title, date options, who has answered |
| POST | `/trips/:ref/members` | | Join; returns your token |
| GET | `/trips/:ref/me` | yours | Your name, answers (with budget) and vote |
| PUT | `/trips/:ref/me/constraints` | yours | Dates, private budget, airport, must-haves |
| POST | `/trips/:ref/plans` | organizer | Run the planner; starts a fresh vote |
| GET | `/trips/:ref/plans` | optional | Latest plans and vote counts (`null` before the first run) |
| PUT | `/trips/:ref/me/vote` | yours | Vote for a plan; changing it replaces your vote |
| POST | `/trips/:ref/choice` | organizer | Lock in the plan the group is going with (`null` unlocks) |
| GET | `/trips/:ref/booking` | optional | Who books what, with filled-in links; with your token, your own flight |
| PUT | `/trips/:ref/me/booked/flight` or `/stay` | yours | "I booked it" (or undo); the organizer books the stay |
| POST | `/trips/:ref/expenses` | yours | Add an expense, split evenly among everyone or `splitAmong` (same currency for now) |
| GET | `/trips/:ref/expenses` | member | Expenses and paybacks, newest first |
| DELETE | `/trips/:ref/expenses/:id` | adder, payer or organizer | Delete an expense |
| POST | `/trips/:ref/payments` | yours | "I paid Maya back $310": counts toward evening out |
| DELETE | `/trips/:ref/payments/:id` | either person or organizer | Undo a payback |
| PUT | `/trips/:ref/me/pay-handles` | member | Your Venmo / PayPal / Cash App names for pay-back links |
| GET | `/trips/:ref/balances` | member | Your balance, everyone's, and the fewest payments left to settle up (with pay links on the ones you owe) |
| POST | `/trips/:ref/me/whatsapp` | yours | A wa.me link with a one-time code that connects your WhatsApp to this trip |
| POST | `/trips/:ref/signin` | | Trade a one-time code from the WhatsApp chat for a token on this browser |
| GET | `/whatsapp` | | Whether WhatsApp is on, and the number to message |
| GET, POST | `/webhooks/whatsapp` | Meta's signature | Meta's verify check, and incoming messages |
| GET | `/cron/nudges` | `CRON_SECRET` | Daily WhatsApp reminders (Vercel Cron) |

## Not yet

- Accounts (Supabase phone sign-in). Today your place in a trip lives in one browser.
- Search any destination (Google Places). The site offers a starter list of 26.
- WhatsApp group chats (need Meta's verified badge), the Expo app, tracking, calls and voice (Phases 2–4).
- `DuffelProvider` is written to Duffel's v2 API and tested against recorded responses, not yet against a real token.
