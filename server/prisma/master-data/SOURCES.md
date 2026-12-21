# Master data files (P1-05): sources

Files in this folder are imported by `pnpm db:seed` / `pnpm db:reset` (only when they differ from the database)
and can be imported by hand with `pnpm master:import <kind> <file> [--apply]` (see `server/README.md`).
Nothing in them was written from memory: every name and code comes from the source below, or from the NB LAO
team's review (listed cell by cell).

**Status:** districts reviewed by the NB LAO team (21 Dec 2026). Province names, Thai names and the comparison with
the LSB list are still open (tasks.md L-10).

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
- District names were reviewed by the NB LAO team on 21 Dec 2026 (see "Changed by the NB LAO team" below).
  Province names and the Thai names are not reviewed yet.
- English spellings of provinces follow the NGD romanisation, which differs from common spellings in places
  (e.g. "Louangphabang" / Luang Prabang, "Xaignabouly" / Sainyabuli). Decide which spelling customers should see.
- Not yet compared with the Lao Statistics Bureau (LSB) census 2025 list: the LSB publishes it only inside a
  13.8 MB PDF (https://www.lsb.gov.la/phc/), which could not be read automatically. Check district names against it.
- Sub-districts (ຕາແສງ) are being created since 2025–2026; they are not in this data and not in the database yet.

### Changed by the NB LAO team (21 Dec 2026)

Reviewed by Manop (NB LAO). Only these cells differ from the NGD source; codes and all other cells are as in the source.
52 changes: 6 Lao names, 46 English names.

| code | column | NGD value | new value |
|---|---|---|---|
| 0101 | `name_en` | Chanthabuly | Chanthabouly |
| 0103 | `name_en` | Xaysetha | Xaysettha |
| 0109 | `name_en` | Mayparkngum | Pakngum |
| 0206 | `name_en` | Nhot Ou | Yot-ou |
| 0405 | `name_en` | Beng | Baeng |
| 0406 | `name_en` | Hoon | Houn |
| 0407 | `name_en` | Pakbeng | Pakbaeng |
| 0501 | `name_en` | Huoixai | Huayxai |
| 0602 | `name_en` | Xieng Ngeun | Xiengngeun |
| 0607 | `name_en` | Pak Xeng | Pakxaeng |
| 0801 | `name_en` | Xayabury | Xayabouly |
| 0805 | `name_en` | Xienghone | Xienghon |
| 0806 | `name_en` | Phiang | Phieng |
| 0807 | `name_en` | Parklai | Paklai |
| 0808 | `name_en` | Kenethao | Kaenthao |
| 0809 | `name_en` | Botene | Botaen |
| 0901 | `name_en` | Pek | Paek |
| 0903 | `name_lo` | ໜອງແຣດ | ໜອງແຮດ |
| 0903 | `name_en` | Nonghed | Nonghaet |
| 0904 | `name_en` | Khoune | Khoun |
| 0905 | `name_lo` | ໜອກໄມ | ໝອກໃໝ່ |
| 0905 | `name_en` | Mork | Mokmay |
| 1003 | `name_en` | Keo Oudom | Keo-oudom |
| 1007 | `name_en` | Xanakharm | Xanakham |
| 1008 | `name_en` | Mad | Maed |
| 1010 | `name_en` | Hinherb | Hinheup |
| 1101 | `name_en` | Pakxane | Pakxan |
| 1104 | `name_en` | Bolikhanh | Bolikhan |
| 1201 | `name_en` | Thakhek | Thakhaek |
| 1203 | `name_lo` | ໝອງບົກ | ໜອງບົກ |
| 1205 | `name_en` | Nhommalath | Yommalath |
| 1207 | `name_en` | Nakay | Nakai |
| 1210 | `name_lo` | ຄຼນຄຳ | ຄູນຄຳ |
| 1303 | `name_en` | Atsaphangthong | Athsaphangthong |
| 1305 | `name_en` | Sepone | Xepon |
| 1307 | `name_lo` | ທາພັງທອງ | ທ່າປາງທອງ |
| 1308 | `name_en` | Songkhone | Songkhon |
| 1310 | `name_en` | Xonbuly | Xonnabouly |
| 1311 | `name_en` | Xaybuly | Xaybouly |
| 1312 | `name_en` | Vilabuly | Vilabouly |
| 1313 | `name_en` | Atsaphone | Athsaphon |
| 1314 | `name_en` | Xayphoothong | Xayphouthong |
| 1402 | `name_en` | Ta Oi | Ta-oy |
| 1403 | `name_en` | Toomlarn | Toumlan |
| 1404 | `name_en` | Lakhonepheng | Lakhonpheng |
| 1406 | `name_en` | Khongxedone | Khongxedon |
| 1408 | `name_en` | Samuoi | Samuay |
| 1502 | `name_lo` | ກະເລິມ | ກະລຶມ |
| 1601 | `name_en` | Pakse | Pakxe |
| 1602 | `name_en` | Sanasomboon | Xanasomboun |
| 1603 | `name_en` | Bachiangchaleunsook | Bachiengchaleunsouk |
| 1704 | `name_en` | Sanxay | Xanxay |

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
