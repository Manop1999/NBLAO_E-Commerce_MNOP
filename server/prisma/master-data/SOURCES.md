# Master data files (P1-05): sources

Files in this folder are imported by `pnpm db:seed` / `pnpm db:reset` (only when they differ from the database)
and can be imported by hand with `pnpm master:import <kind> <file> [--apply]` (see `server/README.md`).
Nothing in them was written from memory: every name and code comes from the source below.

**Status: waiting for the team's review.** The files must be checked by the team before launch (tasks.md L-10).

## provinces.csv and districts.csv

| | |
|---|---|
| Source | OCHA / Humanitarian Data Exchange (HDX), "Lao People's Democratic Republic – Subnational Administrative Boundaries" (COD-AB) |
| Original data | National Geographic Department (NGD), Lao PDR |
| URL | https://data.humdata.org/dataset/cod-ab-lao (file `lao_admin_boundaries.xlsx`, sheets `lao_admin1`, `lao_admin2`) |
| Version | version 1, updated 18 Dec 2026 (`updated` = 2026-12-18), valid from 13 Nov 2019 |
| Retrieved | 21 Dec 2026 |
| License | Creative Commons Attribution for Intergovernmental Organisations (CC BY-IGO): keep this attribution |
| Rows | 18 provinces (17 provinces + Vientiane Capital), 148 districts |

How the columns were made (script kept outside the repository; the steps are simple enough to repeat by hand):
- `code` = the source's `adm1_srcid` / `adm2_srcid` without the leading `LA` (`LA01` → `01`, `LA0101` → `0101`).
  Every district code starts with its province code.
- `name_lo` = `adm*_name1` (Lao). District names had the prefix `ມ. ` (ເມືອງ) in the source; it was removed so
  provinces and districts read the same way (the form label already says ແຂວງ / ເມືອງ).
- `name_en` = `adm*_name` (English, spelled as in the source, e.g. "Louangphabang", "Xaisomboon").
- `name_th` = empty: no official Thai source. Screens show the English name in Thai until the team fills it in.
- `sort_order` = order of the code, in steps of 10 (room to insert later).

Points for the team to check:
- **0109** Lao "ປາກງື່ມ" but English "Mayparkngum": the source's two names do not say the same thing.
- English spellings follow the NGD romanisation, which differs from common spellings in places
  (e.g. "Louangphabang" / Luang Prabang, "Xaignabouly" / Sainyabuli). Decide which spelling customers should see.
- Not yet compared with the Lao Statistics Bureau (LSB) census 2025 list: the LSB publishes it only inside a
  13.8 MB PDF (https://www.lsb.gov.la/phc/), which could not be read automatically. Check district names against it.
- Sub-districts (ຕາແສງ) are being created since 2025–2026; they are not in this data and not in the database yet.

## villages.csv

Not provided yet. Until it exists, the API returns an empty village list and addresses take the village as text
(decision D-21). Format (CSV UTF-8, header row, any column order):

| column | required | note |
|---|---|---|
| `district_code` | yes | as in `districts.csv` (e.g. `0101`) |
| `code` | no | official village code if known; unique |
| `name_lo` | yes | unique within its district |
| `name_en` | no | empty → the Lao name is shown |
| `name_th` | no | empty → the English (or Lao) name is shown |
| `sort_order` | no | whole number; empty = 0 (then sorted by Lao name) |
| `active` | no | `yes` / `no`; empty = yes |

## Units of measure

Seeded by the migration `20261222000000_master_data` (18 units approved on 21 Dec 2026). Lao and Thai names are
common words chosen by the project, not official data. Change them with a `units` file
(`code, name_lo, name_en, name_th, decimals, sort_order, active`).
