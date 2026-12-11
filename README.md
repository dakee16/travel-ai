# Tragent

An AI travel agent for group trips. Everyone answers privately (dates, budget, home airport, must-haves), Tragent returns 3 plans with the reasoning and trade-offs, people vote, then book through links. Later it tracks the trip and settles who owes whom.

This repo is **Phase 0** of the build plan: the foundation and the planning engine. It runs fully on sample data, and switches to real flights/stays (Duffel) and real writing (Claude) when you add keys.

## Try it

Needs Node 22+ and pnpm 10.

```bash
pnpm install
pnpm demo          # plans the sample Cancún trip for 6 friends
pnpm test          # all tests
pnpm typecheck
pnpm dev:api       # API on http://localhost:8787
```

To use real data, copy `.env.example` to `.env` and fill in `DUFFEL_ACCESS_TOKEN` and/or `ANTHROPIC_API_KEY`. Without them, the demo and API use built-in sample fares and plain-text explanations.

## Deploy the API to Vercel

New project from this repo, then:

- **Root Directory:** `apps/api`
- **Application Preset:** Hono
- **Build and Output Settings:** leave as they are. `apps/api/vercel.json` runs `pnpm run build`, which type-checks and bundles the API into `dist/index.js`.
- **Environment Variables:** none needed to start (sample data). Add `ANTHROPIC_API_KEY` and `DUFFEL_ACCESS_TOKEN` for real plans, and `ALLOWED_ORIGINS` once the website has a domain.

Then open `/health` on the deployment URL.

The API keeps trips in memory until the Supabase store is in, so data disappears when Vercel restarts the function. Fine for trying it, not for real users.

Why the bundle: Vercel's own TypeScript check doesn't follow pnpm's symlinks in a monorepo and reports wrong type errors, so we hand it plain JavaScript and do the type check ourselves.

## What's here

| Path | What it does |
|---|---|
| `packages/shared` | Types and rules everyone uses: money in whole cents, date formatting, trip/member schemas, expense splitting and "fewest payments" settling. |
| `packages/agent` | The planner. Picks the dates most people can make, searches flights from every home airport and stays that sleep the group, builds candidate combos, scores them against each person's private budget and must-haves, and picks **value / best fit / splurge**. |
| `packages/agent/src/writer` | Turns plan facts into a short "why" and "trade-off". Claude writes it when a key is set; a template otherwise. A checker rejects any price, time or number that isn't in the facts, and falls back to the template. |
| `packages/agent/src/providers` | `MockProvider` (sample data) and `DuffelProvider` (real flights and stays). |
| `apps/api` | Hono API (`src/index.ts` is the Vercel entry, `src/routes.ts` the routes): create a trip, join from the link, submit private answers, generate plans, vote, add expenses, see balances. In-memory store for now. |
| `supabase/migrations` | The full v1 database (18 tables) with row-level security. |
| `packages/db` | Runs the migration in a real Postgres (PGlite) and tests the privacy rules. |
| `packages/ui` | Design tokens from the dark liquid-glass screens: colours, glass, radius, type. |

## Rules the code enforces

- **Budgets stay private.** They never leave the planner: the model only sees plan facts (no names, no budgets), the API never returns them, and the database lets each person read only their own (not even the organizer can see others').
- **Code does the maths, the model does the words.** Every price comes from the provider and our own arithmetic; the writer can't add a number that isn't in the facts.
- **Money is exact.** Whole cents, remainders shared out fairly, balances always add to zero.
- **No holding money.** Expenses produce "who pays whom" with pay links later; Tragent never touches funds.

## API

| Method | Path | |
|---|---|---|
| POST | `/trips` | Organizer creates a trip with date options and a destination |
| GET | `/trips/:id` | Public view: title, dates, who has answered (no budgets) |
| POST | `/trips/:id/members` | Join from the trip link, optionally with answers |
| PUT | `/trips/:id/members/:memberId/constraints` | Dates, private budget, airport, must-haves |
| POST / GET | `/trips/:id/plans` | Generate / fetch the 3 plans |
| POST | `/trips/:id/votes` | One vote per member, returns the tally |
| POST | `/trips/:id/expenses` | Add an expense, split evenly (same currency for now) |
| GET | `/trips/:id/balances` | Balances and the fewest payments to settle up |

## Not yet

- Auth (Supabase phone OTP) and a Supabase-backed store in the API: the schema is ready, the API still uses memory.
- The web trip link (Next.js) and the Expo app.
- WhatsApp, tracking, calls and voice (Phases 1–4).
- `DuffelProvider` is written to Duffel's v2 API but hasn't been run against a live key yet.
