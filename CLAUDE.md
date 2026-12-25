# NB LAO E-Commerce: instructions for Claude Code

This file is read automatically at the start of every Claude Code session. Read it, then `docs/plan/README.md` and `docs/plan/tasks.md`, before doing any work.

> `AGENTS.md` is a leftover from the Figma Make scaffold. It is **out of date**: no dev server is already running, and the project now has a backend. Do not follow it; this file replaces it.

## Who you work with
- The developer is the only developer, working with AI, Monday–Friday.
- **Reply in Lao**, in plain, simple words. Code, commit messages, identifiers and code comments stay in English.
- Explain what you changed and why in a few lines. Flag anything you could not verify.

## The plan (fast-track v3.03, approved 25 Dec 2026)
- **Goal:** MVP soft launch **Mon 26 Apr 2027**, public launch **by 5 May 2027**, at `shop.nblao.com`.
- **Phases:**
  - Phase 0: 7–11 Dec
  - Phase 1: 14–25 Dec + 8–12 Feb
  - Paused for NB TRD: 28 Dec 2026 – 5 Feb 2027
  - Phase 2: 15 Feb – 12 Mar
  - Phase 3: 15 Mar – 16 Apr
  - Launch prep: 19–30 Apr
  - After launch, "ເຕີມ MVP" (MVP+) runs 3 May – 10 Sep 2027.
- **Must-haves at launch:**
  - Online ordering with bank transfer/QR + COD
  - RFQ → quotation PDF (B2B)
  - Company-specific price groups
  - Stock + invoice PDF
- **Deferred to MVP+. Do not build these before launch unless the developer says so:**
  - Purchase orders and receiving
  - Meilisearch and the 150k-SKU load test
  - PWA and advanced SEO
  - Quick order
  - Returns module
  - Marketing / System Admin roles and the custom role builder
  - Email templates
  - Import rollback
  - Import quotation lines from Excel into a draft quotation (Excel export only at launch, P3-06)
- **Full plan document:** `D:\NB-ECommerce\Plan Website E-Commerce\ແຜນພັດທະນາລະບົບ_E-Commerce_ສະບັບສົມບູນ_v3.03.docx`, section 3.
- **Task list:** `docs/plan/tasks.md`. Work on **one task ID at a time**.

## How to work on a task
1. Read the task in `docs/plan/tasks.md` (ID, scope, "Done when").
2. Propose a short plan first (use Plan mode) and wait for the developer's OK before editing code.
3. **Branch:** `p<phase>/<task-id>-<short-slug>`, for example `p1/P1-01-accountant-role`, created from an up-to-date `main`.
   - Never commit directly to `main`.
   - Never push, merge or open a PR unless the developer asks.
4. Write or update tests with the code.
5. Run the checks below until they pass.
6. In the same branch, update the task's status in `docs/plan/tasks.md`: ⬜ todo → 🔄 in progress → ✅ done, plus a one-line note.
7. Commit with a clear English message: `P1-01: add Accountant role and permissions`.
8. Summarise in Lao for the developer:
   - what changed
   - how it was tested
   - what is left
   - anything the developer must decide

## Checks (same as CI, `.github/workflows/ci.yml`)
```sh
pnpm install --frozen-lockfile
pnpm install --frozen-lockfile --dir server
pnpm --dir server db:generate
pnpm --dir server test                         # server unit tests
pnpm test                                      # frontend tests (vitest)
pnpm exec tsc --noEmit -p server/tsconfig.json
pnpm exec tsc --noEmit -p tsconfig.json
pnpm build && node scripts/verify-build-output.mjs
pnpm --dir server test:db                      # needs local PostgreSQL (Docker), see server/README.md
```
- Toolchain: Node 22, pnpm 10.34.3 (`.mise.toml`).
- The developer's computer runs Windows; PostgreSQL 17 runs in Docker Desktop (`server/docker-compose.yml`).

## Architecture (keep it; do not switch frameworks)
- **Frontend + Admin:** React 19, Vite 8, Tailwind 4, React Router 7 in `src/` (admin under `/admin`).
  - Languages: Lao, Thai, English.
  - Currencies: LAK, THB, USD.
- **Backend:** standalone package in `server/`: Fastify, Node 22, zod, Prisma 7, PostgreSQL 17. Read `server/README.md`.
- **Data sources:** the storefront uses `VITE_CATALOG_SOURCE` / `VITE_AUTH_SOURCE`.
  - `demo` is the only value allowed for GitHub Pages builds.
  - `api` is for local development only.
  - `scripts/verify-build-output.mjs` enforces this.
- **Roles in code today (6, launch set):** SUPER_ADMIN (= Owner), ADMIN (= Manager), MANAGER (= Sales Manager), SALES, WAREHOUSE, ACCOUNTANT (added in P1-01).
  - Role → permission map: `server/src/auth/roles.ts`, `permissions.ts`.

## Rules that must never be broken
- **Never cut:** security, 2FA, permission checks on the server, money correctness, price correctness, stock correctness, the audit log, backups.
- **Money:** integer minor units (`{ minor, currency, decimals }`) — never floats.
- **Stock:** changes only through ledger movements; never edit a quantity in place.
- **Auditing:** every privileged action writes an audit event. The audit log is append-only.
- **Approvals:** the requester can never approve their own request.
- **Secrets:** never commit `.env`, `.env.local`, keys or passwords. Nothing secret in `VITE_*`.
- **Database:** never point the server or scripts at a non-local database before the launch-prep phase. The local-database guard (`assertLocalDatabase`) stays.
- **GitHub Pages:** must keep building the demo site; do not break `deploy.yml`.
- **Deleting things:** do not delete files, branches or data without asking.

## When behind schedule
- If a checkpoint slips by more than one week, tell the developer. Propose the next item on the cut list in `docs/plan/README.md`.
- Never quietly reduce quality to save time.
