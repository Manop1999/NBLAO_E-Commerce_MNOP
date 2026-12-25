# Task list: fast-track plan v3.03

Status markers: ⬜ todo · 🔄 in progress · ✅ done · ✂️ cut (moved to MVP+) · ⏸ blocked (say what it waits for).

Use one branch per task: `p<phase>/<ID>-<slug>`. Update the status and the note in the same branch.

Each task has a size in working days at about 32 h/week. The total per phase matches the plan.

---

## Phase 0 · ກຽມງານ · 7–11 Dec 2026
**Checkpoint, Fri 11 Dec:** the database design is approved, and Phase 1E is merged into `main`.

| ID | Task | Size | Status | Note |
|---|---|---|---|---|
| P0-01 | Add plan docs (`CLAUDE.md`, `docs/plan/`) to the repo | 0.1 | ✅ | Committed on `p0/P0-01-plan-docs` (8 Dec). |
| P0-02 | Review and merge Phase 1E (`feature/phase-1e-auth`, PR #5, 19 commits ahead of `main`) | 1 | ✅ | PR #5 merged 5 Nov; local `main` pulled 8 Dec. All CI checks pass on Windows: frontend 171/171, server 158/158, `test:db` 108/108, tsc + build OK. |
| P0-03 | Data model design for the MVP (`docs/design/data-model-mvp.md`) | 1.5 | ✅ | Approved 9 Dec with 4 provisional decisions awaiting confirmation: D-03 VAT and D-05 invoice numbering (accountant, by 15 Jan); D-15 discount thresholds and D-22 COD in LAK only (management). |
| P0-04 | Spike: Lao search in PostgreSQL | 0.5 | ✅ | Decision in `docs/design/spikes.md`: normalised text + `pg_trgm` (substring → no tone marks → similarity 0.3, configurable), 40/40 found, p95 ≤ 26 ms for normal queries at 10k; needs a UTF-8 `LC_CTYPE`; aliases for loanword spellings. |
| P0-05 | Spike: Lao PDF (quotation/invoice) | 0.5 | ✅ | Confirmed 11 Dec: HTML→PDF with Chromium is the main approach, pdfkit + Segmenter + OpenType (B3) the fallback. Phetsarath OFL has no Latin glyphs, so Sarabun covers Thai/Latin. Samples in `docs/design/samples/p0-05/` (email fixed to info@nblao.com); developer checked them. |
| P0-06 | Phase 0 checkpoint note | 0.1 | ✅ | `docs/plan/checkpoints/phase-0.md`: checkpoint passed on time; open items D-03, D-05, D-15, D-22; risks: production DB locale, Chromium size/RAM. Phase 0 branches still need merging into `main` before P1-01. |

**P0-02 · Done when:**
- All checks in `CLAUDE.md` pass, including `test:db`.
- Failures are fixed on the branch.
- The developer merges PR #5 on GitHub.
- Local `main` is pulled and up to date.

**P0-03 · Scope:**
- **Tables:**
  - customer groups and price groups (price per group per variant)
  - warehouses and stock ledger (movements, with a reason)
  - stock adjustments with approval
  - orders and order lines (price snapshot)
  - payments (transfer/QR slip, COD, status, verified by)
  - shipments: zones, fee table, branch pickup, tracking number
  - RFQ, quotations and lines
  - invoices: numbering sequence, VAT fields
  - master data: provinces / districts / villages, units of measure
  - approvals: generic request + decision
- **Leave hooks only (no build) for:** credit terms, purchase orders, cross-border.
- **Rules:**
  - Money is stored as integer minor units.
  - Every table has `created_at` / `updated_at` / `created_by`.

**P0-03 · Done when:** the developer approves the document. Then this task is ✅. Migrations are written per task in Phases 1–3.

**P0-04 · Scope:**
- Seed 10,000 synthetic products with Lao / English names.
- Compare `ILIKE` with `pg_trgm` (GIN), and Lao matching without word breaks.
- Measure p95 latency.

**P0-04 · Done when:** the results and the decision are written in `docs/design/spikes.md`.

**P0-05 · Scope:**
- Render one quotation in Lao and English with Phetsarath OT. Check the font licence first.
- Compare an HTML→PDF approach with a JS PDF library.

**P0-05 · Done when:** a sample PDF is in `docs/design/samples/`, and the decision is in `spikes.md`.

---

## Phase 1 · ພື້ນຖານ · 14–25 Dec 2026 + 8–12 Feb 2027 (paused 28 Dec – 5 Feb for NB TRD)
**Checkpoint, Fri 12 Feb:** staff log in with their real roles at `staging.shop.nblao.com`.

| ID | Task | Size | Status | Note |
|---|---|---|---|---|
| P1-01 | ACCOUNTANT role: enum, migration, permission map, data scope, tests | 1.5 | ✅ | Sees orders/payments/invoices (new `payments.view`, `invoices.view`, `invoices.export`), verifies payments, no catalog/price/stock/customer access; 2FA mandatory; audit scope `payment.`/`invoice.`/`fx_rate.` events; Manager loses `payments.verify` (D-22). |
| P1-02 | 2FA mandatory for every staff role (today only 3 roles) | 1 | ✅ | `MFA_MANDATORY_ROLES` = all staff roles (future roles included). Staff without 2FA enrol at next sign-in; open sessions are tightened to enrolment on their next request. Recovery codes tested for Sales/Warehouse. 2FA reset stays Super Admin only. |
| P1-03 | Admin › Staff screens: list, invite, change role, disable; wired to the `adminStaff` API | 3 | ✅ | `src/admin/ApiStaffPanel.tsx` (API mode, Super Admin/Admin only): list + filters, invite with setup link, edit name/role/team, suspend/disable/reactivate, setup/reset links, 2FA reset (SA), teams; step-up retry. EN/LO/TH texts; Lao uses "ເຂົ້າລະບົບ" and "ໜ້າທີ່" everywhere; role names stay English; language switcher in the Admin header. No server change. |
| P1-04 | Admin › Audit log viewer: filter by actor/action/date, CSV export (permission-gated, itself audited) | 2 | ✅ | `src/admin/ApiAuditPanel.tsx` + `server/src/auth/adminAudit.ts`: filters, paging, names by visibility; CSV export Super Admin only (step-up, audited). Money events by Super Admin/Admin visible to Admin/Accountant with the actor shown as role (option 2). Migration: `actor_role` snapshot, SYSTEM actor, `entity_type`/`entity_id`. |
| P1-05 | Master data: provinces / districts / villages, units of measure; seed + read API | 2 | ✅ | `server/src/master/`: tables + `pnpm master:import` (preview, all-or-nothing apply, audited as SYSTEM) + public `GET /api/master/*`. 18 provinces / 148 districts from HDX COD-AB (NGD, updated 18 Dec 2026), Lao + English names, Thai empty (no official source). Villages empty → village as text (D-21). 18 units seeded by the migration. District names corrected by the NB LAO team (21 Dec 2026, 52 cells, listed in `SOURCES.md`). Open: L-10, L-11. |
| P1-06 | Shipping zones and fee table, branch pickup points; admin CRUD + API | 2.5 | ✅ | `server/src/shipping/` + Admin › Shipping management: 3 methods (DELIVERY / PICKUP / CARRIER_BRANCH), zones by province/district (district wins, remote zone), fees per weight band and period with per-carrier fees (carrier → general → contact), no overlap, versions (409), audit `shipping.*`, public `GET /api/shipping/*`. No fee seeded. Questions for the company: `docs/plan/shipping-questions.md`. Open: L-12. |
| P1-07 | Staging server: Docker deploy to DigitalOcean, `staging.shop.nblao.com`, SSL, daily DB backup + restore test, basic monitoring | 3 | ⏸ | Waits for the DigitalOcean account (18 Dec) and DNS information (18 Dec). Allow non-local DB only through an explicit staging config. Due Fri 12 Feb; unfinished work moves into week 1 of Phase 2. |
| P1-08 | Email sending module (Amazon SES) + SES domain verification (DKIM/SPF merged into the existing record, DMARC) + production access request | 1 | ⏸ | Waits for the AWS account and DNS. Due Fri 12 Feb (with SES verification); unfinished work moves into week 1 of Phase 2. |
| P1-09 | Phase 1 checkpoint: staff log in by role on staging | 0.5 | ⬜ | Due Fri 12 Feb; unfinished work moves into week 1 of Phase 2. |

**P1-01 · Done when:**
- An accountant can see orders, payments and invoices.
- An accountant cannot edit products or prices.
- Tests prove this.

**P1-02 · Done when:**
- Staff without 2FA are forced to enrol at their next login.
- Recovery codes work.

---

## Phase 2 · ສິນຄ້າ & ສະຕັອກ · 15 Feb – 12 Mar 2027
**Checkpoint, Fri 12 Mar:** 300+ real products are in the system, and stock works.

| ID | Task | Size | Status | Note |
|---|---|---|---|---|
| P2-01 | Admin › Categories (multi-level tree: create, move, sort, hide) | 1.5 | ⬜ | |
| P2-02 | Admin › Products full edit: variants, units of measure, specs, images | 3 | ⬜ | Cut list #3: limit variants. |
| P2-03 | Object storage for product images (DigitalOcean Spaces), resize on upload | 1 | ⬜ | |
| P2-04 | Excel/CSV import for products and prices: validate, preview, Manager approval before it takes effect | 2.5 | ⬜ | Rollback is deferred to MVP+. |
| P2-05 | Stock ledger: movements on order / adjust; adjustment approval (> 1M LAK needs Manager); stock view | 3 | ⬜ | Never cut. |
| P2-06 | Search with PostgreSQL (approach chosen in P0-04); switch the storefront catalog to the API on staging | 1.5 | ⬜ | |
| P2-07 | Homepage banners (admin upload + order + schedule) | 1 | ⬜ | Cut list #2. |
| P2-08 | Phase 2 checkpoint: import the data team's 300+ products | 0.5 | ⬜ | Waits for the data team (12 Mar). |

---

## Phase 3 · ການຂາຍ · 15 Mar – 16 Apr 2027
**Checkpoints:**
- Fri 2 Apr: checkout and payment work, and the order email reaches the inbox.
- Fri 16 Apr: the full order flow works, and the soft-launch decision is made.
- UAT starts 5 Apr.

| ID | Task | Size | Status | Note |
|---|---|---|---|---|
| P3-01 | B2B customer sign-up → approval → assign price group; customer sees group prices | 2.5 | ⬜ | Cut list #4: fall back to quotation-only pricing. |
| P3-02 | Server-side cart (replaces the browser-only cart) | 1.5 | ⬜ | |
| P3-03 | Checkout: address (master data), shipping fee, order creation, stock reservation, idempotency | 3 | ⬜ | |
| P3-04 | Payment: bank transfer / QR slip upload → Accountant verifies → paid; COD | 2.5 | ⬜ | |
| P3-05 | Order admin flow: confirm, pack, ship, tracking number, cancel (stock returns via the ledger) | 2 | ⬜ | |
| P3-06 | RFQ → quotation in Admin → quotation PDF (Lao/English) → convert to order; Excel (.xlsx) export of a quotation (read-only) | 2.5 | ⬜ | Discount approval thresholds apply. Adds `company_profile` (seller details, Admin settings page, audited, snapshotted on each quotation). Edit in DRAFT only; after SENT an edit is a new revision. PDF by Chromium (P0-05). |
| P3-07 | Invoice PDF with numbering + VAT | 1.5 | ⬜ | Cut list #5: HTML print page. |
| P3-08 | Emails: order confirmation + status changes | 1 | ⬜ | Cut list #1: keep only the confirmation. |
| P3-09 | Basic SEO: page titles, descriptions, sitemap | 0.5 | ⬜ | |
| P3-10 | UAT support (from 5 Apr): fix reported issues | 2 | ⬜ | |

---

## Launch prep · 19–30 Apr 2027
| ID | Task | Size | Status | Note |
|---|---|---|---|---|
| L-01 | Security review: OWASP checklist, rate limits, headers, secrets, dependency audit | 1.5 | ⬜ | |
| L-02 | Production server, point `shop.nblao.com` to it, SSL, backup + restore test, monitoring | 1.5 | ⬜ | |
| L-03 | Real data import, stock count, staff accounts and roles | 1 | ⬜ | |
| L-04 | Staff training + short Lao user guide | 1 | ⬜ | |
| L-05 | Soft launch Mon 26 Apr → public launch by 5 May 2027 | — | ⬜ | |
| L-06 | NB TRD coexistence config (plan v3.02 §25.1): web prefixes `NBL-QTW-YYMM-NNN` (quotes), `NBL-INVW-YYMM-NNN` (invoices; D-05, accountant confirms by 15 Jan), `NBL-RFQW-YYMM-NNN` (RFQs) — same NBL-<code>-YYMM-NNN pattern as NB TRD (NBL-RFQ/QT/SO/PO/DN/INV/REC); D-14 default 30 days + per-customer `companies.quote_validity_days`; `companies.code` = CM code; `payment_terms_days` on import | 0.5 | ⬜ | Added 11 Dec 2026 · updated 11 Dec (v3.02) |
| L-07 | Admin menu follows permissions: hide every Admin section the role cannot use (today Sales still sees Settings, Currency & Pricing and other demo sections; only Staff is hidden). Server checks stay the protection | 1 | ⬜ | Added 21 Dec 2026 (P1-03 manual check) · not before launch prep unless moved |
| L-08 | Translate the remaining Admin texts into Lao/Thai (Reviews, Loyalty, Currency & Pricing, dashboard) | 1 | ⬜ | Added 21 Dec 2026 (P1-03 manual check) · Lao terms: "ເຂົ້າລະບົບ", "ໜ້າທີ່" |
| L-09 | Audit log: show event types as readable names in Lao/Thai/English instead of codes (e.g. `payment.verified`) | 1 | ⬜ | Added 21 Dec 2026 (P1-04 review) · Lao: "ເຫດການ" for event |
| L-10 | Master data review: the team checks province names in `server/prisma/master-data/` (Lao, English spelling; districts were reviewed on 21 Dec 2026), compares with the LSB census 2025 list, fills Thai names, and re-imports with `pnpm master:import` | 0.5 | ⬜ | Added 21 Dec 2026 (P1-05) · needed before addresses go live (P3-01) |
| L-11 | Villages: import `villages.csv` (format in `server/prisma/master-data/SOURCES.md`) when the team has an official list; otherwise launch with the village typed as text (D-21). Note the new sub-district level (ຕາແສງ, 2025–2026) | 1 | ⬜ | Added 21 Dec 2026 (P1-05) · optional for launch |
| L-12 | Shipping data: after the company answers `docs/plan/shipping-questions.md`, Admin enters zones, fees, pickup points and carriers in Admin › Shipping management, and checks them in the Customer preview tab | 0.5 | ⬜ | Added 21 Dec 2026 (P1-06) · **due Fri 12 Mar 2027, before P3-03 checkout**, not launch prep; company answers the shipping questions by 8 Feb |

---

## MVP+ (ເຕີມ MVP) · 3 May – 10 Sep 2027: do not start before launch
- Purchase orders + receiving
- Meilisearch + 150k-SKU load test
- PWA, advanced SEO
- Quick order
- Returns module
- Marketing / System Admin roles + custom role builder
- Email templates
- Import rollback
- Import quotation lines from Excel into a draft quotation (export only at launch, P3-06)
- Carrier API integration (Anousith, HAL…): live fees, tracking status, booking (P1-06 keeps carriers and a tracking link only)
- NB TRD data import (plan v3.02 §25.2, est. 12–16 days, after MVP is stable): multiple invoices per order + payment milestones (deposit, progress, final, retention with return date); partial payments (changes D-24) + payment deductions (transfer fee, withholding tax, discount) + auto-close ≤ 10,000 LAK; credit terms → `invoices.due_date` + aging by accounting period 26→25; receipts `NBL-REC-YYMM-NNN`; suppliers + purchase orders `NBL-PO-YYMM-NNNN` with actual FX and supplier payments (merge with "Purchase orders + receiving"); quotation follow-up + lost reason + statuses FOLLOWING/PARTIAL; numbered delivery notes `NBL-DN-YYMM-NNN` with partial delivery; period FX rate + actual FX; CSV import keyed by NB TRD UUIDs
