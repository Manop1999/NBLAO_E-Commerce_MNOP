# ແບບຖານຂໍ້ມູນ MVP (P0-03)

**ສະຖານະ:** ອະນຸມັດແລ້ວ 9 ທ.ວ 2026, ມີ 4 ຂໍ້ເປັນຄ່າຊົ່ວຄາວ ລໍຢືນຢັນ (D-03, D-05, D-15, D-22 — ເບິ່ງພາກ 17).
ເພີ່ມ 11 ທ.ວ 2026 (ຫຼັງ P0-05): `company_profile` (5.1), ກົດການແກ້ໃບສະເໜີລາຄາ (8.2), Export Excel ຂອງໃບສະເໜີລາຄາ (8.4) — ເບິ່ງ D-26…D-29.
**ອີງໃສ່:** ໃບສະເໜີລາຄາມາດຕະຖານຂອງບໍລິສັດ NBL-Q-2611-003 (THB, ອາຍຸ 60 ມື້, ລາຄາບໍ່ລວມ VAT, Credit 30 days, DDP site).
**ຂອບເຂດ:** ຕາມ [`docs/plan/tasks.md`](../plan/tasks.md) ວຽກ P0-03.
**ສິ່ງທີ່ເອກະສານນີ້ບໍ່ເຮັດ:** ບໍ່ແກ້ `server/prisma/schema.prisma`, ບໍ່ສ້າງ migration, ບໍ່ແກ້ໂຄ້ດ.
Migration ຈະຂຽນເທື່ອລະວຽກ ໃນ Phase 1–3 (ເບິ່ງພາກ 16).

ວິທີອ່ານ:
- ຊື່ table, column, enum ແລະ ຕົວລະບຸໃນໂຄ້ດ ເປັນພາສາອັງກິດ (ຕາມແບບຂອງ schema ປັດຈຸບັນ: `snake_case` ໃນຖານຂໍ້ມູນ, `camelCase` ໃນ Prisma ຜ່ານ `@map`).
- ແຕ່ລະພາກບອກ table ທີ່ມີຢູ່ແລ້ວ (✔), table ໃໝ່ (＋) ແລະ ສ່ວນທີ່ເປັນ "hook" ເທົ່ານັ້ນ (⚓ = ໃສ່ column/enum ໄວ້ລ່ວງໜ້າ ແຕ່ບໍ່ສ້າງໜ້າຈໍ ຫຼື API).
- ຂໍ້ທີ່ມີເຄື່ອງໝາຍ **[D-xx]** ອ້າງເຖິງຜົນຕັດສິນໃນພາກ 17.

---

## 1. ກົດທົ່ວໄປ (ໃຊ້ກັບທຸກ table ໃໝ່)

### 1.1 ກະແຈ ແລະ ຊື່
- Primary key ເປັນ `uuid` (`@default(uuid()) @db.Uuid`) ຄືກັບ table ໃນ Phase 1E.
- ຍົກເວັ້ນຂໍ້ມູນຫຼັກທີ່ມີລະຫັດມາດຕະຖານ (ແຂວງ/ເມືອງ/ບ້ານ, ຫົວໜ່ວຍ, ສະກຸນເງິນ): ໃຊ້ `code` ເປັນ unique ແຕ່ PK ຍັງເປັນ uuid.
- ເລກເອກະສານທີ່ຄົນເຫັນ (ເລກ order, ເລກໃບສະເໜີລາຄາ, ເລກໃບເກັບເງິນ) ເປັນ column `number` ແຍກຕ່າງຫາກ, unique, ບໍ່ແມ່ນ PK.

### 1.2 Column ບັງຄັບ
ທຸກ table ໃໝ່ມີ:

| Column | ປະເພດ | ໝາຍເຫດ |
|---|---|---|
| `created_at` | `timestamptz` | `@default(now())` |
| `updated_at` | `timestamptz` | `@updatedAt` |
| `created_by_type` | `actor_type` (`STAFF` / `CUSTOMER` / `SYSTEM`) | ຈຳເປັນ ເພາະລູກຄ້າກໍສ້າງຂໍ້ມູນໄດ້ (cart, RFQ, order, ສະລິບ) |
| `created_by_id` | `uuid?` | null ເມື່ອ `SYSTEM` (CHECK) |

- Table ແບບ append-only (`stock_movements`, `audit_events`, `*_status_history`) ບໍ່ມີ `updated_at` ເພາະບໍ່ມີການແກ້.
- `actor_type` ເປັນ enum ໃໝ່. `SubjectType` (STAFF/CUSTOMER) ທີ່ມີຢູ່ ບໍ່ມີ SYSTEM, ຈຶ່ງບໍ່ໃຊ້ຄືນ.
- **ໃຊ້ຄືນ table ເກົ່າ:** `brands`, `categories`, `products`, `product_variants`, `product_images` ຍັງບໍ່ມີ `created_by_*`. ຈະເພີ່ມໃນ migration ຂອງ P2-01 / P2-02 (null ໄດ້ສຳລັບແຖວເກົ່າ).

### 1.3 ເງິນ
- ເກັບເປັນ **ຈຳນວນເຕັມ minor units**: `<name>_minor BIGINT` + `currency CHAR(3)` (ISO 4217). ບໍ່ໃຊ້ float ຫຼື `numeric` ສຳລັບຈຳນວນເງິນ.
- ຈຳນວນທົດສະນິຍົມມາຈາກສະກຸນເງິນ: LAK = 0, USD = 2, THB = 2 (ຄືກັບ [`src/commerce/money.ts`](../../src/commerce/money.ts)). API ສົ່ງ `{ minor: "<string>", currency, decimals }` ຄືກັບ catalog API ປັດຈຸບັນ.
- CHECK `>= 0` ທຸກ column ເງິນ (ຍົກເວັ້ນ column ທີ່ອອກແບບໃຫ້ຕິດລົບ ເຊັ່ນ ສ່ວນຫຼຸດໃນ credit note ⚓).
- CHECK `currency ~ '^[A-Z]{3}$'` ແລະ ໃນ MVP ຈຳກັດ `IN ('LAK','THB','USD')`.
- ອັດຕາແລກປ່ຽນ: ເກັບເປັນ micro-units (`rate_micro BIGINT`, `RATE_SCALE = 1_000_000`) ຄືກັບ `money.ts`. Table `exchange_rates` ເບິ່ງ 3.3.
- ອັດຕາ VAT ແລະ ສ່ວນຫຼຸດເປັນເປີເຊັນ: ເກັບເປັນ **basis points** (`INT`, 1000 = 10.00%).
- ເອກະສານໜຶ່ງ (order, ໃບສະເໜີລາຄາ, ໃບເກັບເງິນ) ມີ **ສະກຸນເງິນດຽວ**: LAK, THB ຫຼື USD ຕາມທີ່ລູກຄ້າ/ພະນັກງານເລືອກ. ທຸກແຖວ (line) ໃຊ້ສະກຸນເງິນຂອງຫົວເອກະສານ (CHECK ຫຼື ກົດໃນ server). **[D-01]**
- ຖ້າລາຄາຕົ້ນທາງ (ລາຄາສິນຄ້າ ຫຼື ກຸ່ມລາຄາ) ເປັນສະກຸນອື່ນ: server ແປງ ຕອນ checkout ດ້ວຍອັດຕາຂອງມື້ນັ້ນ, ແລະ ເກັບ `fx_rate_micro` + ສະກຸນຕົ້ນທາງ ໄວ້ໃນ order ແລະ order_lines. **[D-01, D-02]**
- ການປັດເສດ: round-half-up ດ້ວຍຈຳນວນເຕັມ (`mulDivRound`). ຈຸດທີ່ປັດ ເບິ່ງ **[D-04]**.

### 1.4 Snapshot
ແຖວຂອງ ໃບສະເໜີລາຄາ, order ແລະ ໃບເກັບເງິນ **ສຳເນົາ** SKU, ຊື່ສິນຄ້າ, ຫົວໜ່ວຍ, ລາຄາຕໍ່ໜ່ວຍ ແລະ ສ່ວນຫຼຸດ ໃນເວລາສ້າງ.
ຫຼັງຈາກນັ້ນ ບໍ່ອ່ານລາຄາ ຫຼື ຊື່ຈາກ catalog ອີກ. ທີ່ຢູ່ຈັດສົ່ງ ແລະ ຂໍ້ມູນຜູ້ຊື້ (ຊື່ບໍລິສັດ, ເລກປະຈຳຕົວຜູ້ເສຍອາກອນ) ກໍສຳເນົາເຊັ່ນກັນ.

### 1.5 ສະຖານະ ແລະ ປະຫວັດ
- ທຸກ table ທີ່ມີຂັ້ນຕອນ (workflow) ມີ column `status` ເປັນ enum.
- ການປ່ຽນສະຖານະທຸກຄັ້ງ: ຂຽນ `audit_events` (OPERATIONAL) + ແຖວໃນ `<table>_status_history` ສຳລັບ order, payment, shipment (ລູກຄ້າເຫັນ timeline ໄດ້ ໂດຍບໍ່ຕ້ອງເປີດ audit log).
- ການປ່ຽນສະຖານະເຮັດດ້ວຍ conditional update (`WHERE status = <ສະຖານະເກົ່າ>`) ເພື່ອກັນສອງຄຳຂໍພ້ອມກັນ (ແບບດຽວກັບ 2FA ໃນ Phase 1E).

### 1.6 ການແບ່ງໜ້າທີ່ (separation of duties)
- ຜູ້ຂໍ ບໍ່ສາມາດອະນຸມັດຄຳຂໍຂອງຕົນເອງ: CHECK `decided_by_id IS NULL OR decided_by_id <> requested_by_id` (ແບບດຽວກັບ `customers.invited_by_id <> approved_by_id`).
- ຜູ້ສ້າງການຊຳລະ ບໍ່ສາມາດຢືນຢັນການຊຳລະນັ້ນເອງ (ຍົກເວັ້ນລູກຄ້າອັບໂຫຼດສະລິບ — ລູກຄ້າບໍ່ແມ່ນພະນັກງານ).

### 1.7 ການລຶບ
- ເອກະສານທາງການ (order, ການຊຳລະ, ໃບເກັບເງິນ, ການເຄື່ອນໄຫວສະຕັອກ, ການອະນຸມັດ) **ບໍ່ລຶບເດັດຂາດ**: ຍົກເລີກ (`CANCELLED`) ຫຼື ໂມຄະ (`VOID`) ເທົ່ານັ້ນ.
- ຂໍ້ມູນຫຼັກ (ກຸ່ມລາຄາ, ສາງ, ເຂດຂົນສົ່ງ) ໃຊ້ `active = false` ແທນການລຶບ. Foreign key ໃຊ້ `onDelete: Restrict`.
- `stock_movements`, `invoices` (ຫຼັງອອກ) ແລະ `*_status_history` ມີ trigger ປະຕິເສດ UPDATE/DELETE/TRUNCATE ຄືກັບ `audit_events`.

---

## 2. ສິນຄ້າ ແລະ variant

✔ ມີແລ້ວ: `brands`, `categories`, `products`, `product_variants`, `product_images`.

### 2.1 ກົດ: ທຸກສິ່ງທີ່ຂາຍໄດ້ ແມ່ນ variant
- ທຸກສິນຄ້າມີ variant ຢ່າງໜ້ອຍ 1 ອັນ. ສິນຄ້າທີ່ບໍ່ມີຕົວເລືອກ ມີ "default variant" ອັນດຽວ (`option_values = {}`, SKU ດຽວກັບສິນຄ້າ). **[D-19]**
- ເຫດຜົນ: ລາຄາກຸ່ມ, ສະຕັອກ, ແຖວ cart/order/ໃບສະເໜີລາຄາ ອ້າງເຖິງ `variant_id` ຢ່າງດຽວ — ບໍ່ຕ້ອງມີສອງທາງ (product ຫຼື variant).

### 2.2 Column ທີ່ຈະເພີ່ມ (P2-02)

| Table | Column | ໝາຍເຫດ |
|---|---|---|
| `products` | `name_lo`, `name_th` | ຊື່ລາວ/ໄທ (ໃຊ້ຄົ້ນຫາ P0-04/P2-06). `name` ເດີມ = ອັງກິດ. |
| `products` | `unit_id` → `units_of_measure` | ແທນ `price_unit` (text) ເທື່ອລະໜ້ອຍ. |
| `products` | `vat_category` (`STANDARD` / `EXEMPT` / `ZERO`) | ຖ້າບາງສິນຄ້າຍົກເວັ້ນ VAT. **[D-03]** |
| `product_variants` | `weight_grams INT?` | ຖ້າຄ່າສົ່ງຄິດຕາມນ້ຳໜັກ. **[D-18]** |
| `products` | `shipping_quote_required BOOL` (ເລີ່ມ false) | ສິນຄ້າໜັກ/ໃຫຍ່ ທີ່ຕ້ອງສອບຖາມຄ່າສົ່ງສະເໝີ (ໝໍ້ແປງ, ເຄື່ອງປັ່ນໄຟ…). ໃຊ້ໃນການຄິດຄ່າສົ່ງ (ພາກ 11). **[D-18]** |
| `product_variants` | `cost_minor BIGINT?` + `cost_currency` | ມູນຄ່າສະຕັອກ ແລະ ເກນອະນຸມັດ 1 ລ້ານກີບ. ເຫັນໄດ້ສະເພາະ Admin/Accountant. **[D-10]** |
| `product_variants` | `barcode TEXT?` | ທາງເລືອກ, ສຳລັບສາງ. |

### 2.3 ຫົວໜ່ວຍ (units of measure)
＋ `units_of_measure`: `code` (unique, ເຊັ່ນ `PCS`, `M`, `ROLL`, `BOX`, `SET`), `name_lo`, `name_en`, `name_th`, `decimals` (0 = ນັບເປັນໜ່ວຍ; 2 = ຂາຍເປັນແມັດໄດ້ ເຊັ່ນ 2.50 ມ), `active`.

- ປະລິມານ (quantity) ທຸກບ່ອນເກັບເປັນ **ຈຳນວນເຕັມ ໃນໜ່ວຍນ້ອຍສຸດ** (`qty_minor BIGINT`), ຄືກັບເງິນ: 2.50 ມ ກັບ `decimals = 2` → `250`. **[D-20]**
- MVP ບໍ່ມີການແປງໜ່ວຍ (ກ່ອງ → ອັນ). ⚓ ຖ້າຕ້ອງການພາຍຫຼັງ: table `unit_conversions`.
- ✔ P1-05: 18 ຫົວໜ່ວຍເລີ່ມຕົ້ນ seed ໃນ migration (ກວມ 9 ໝວດຂອງ NB LAO): PCS, UNIT, SET, PAIR, BOX, PACK, CARTON, ROLL, M (2), LENGTH, SHEET, REAM, KG (3), L (3), BOTTLE, CAN, DRUM, LOT. ຕົວເລກໃນວົງເລັບ = `decimals`, ອັນອື່ນ = 0. ລະຫັດເປັນອັງກິດທຸກພາສາ. CHECK: `code` `^[A-Z0-9]{1,10}$`, `decimals` 0–3.

---

## 3. ລາຄາ ແລະ ກຸ່ມລາຄາ

### 3.1 Table
＋ `price_groups`

| Column | ໝາຍເຫດ |
|---|---|
| `code` | unique, ເຊັ່ນ `RETAIL`, `DEALER_A`, `CONTRACTOR` |
| `name_lo`, `name_en` | |
| `currency` | ສະກຸນເງິນຂອງລາຄາກຸ່ມນີ້ **[D-01]** |
| `is_default` | ກຸ່ມດຽວເທົ່ານັ້ນ (partial unique index) = ລາຄາໜ້າຮ້ານສຳລັບຜູ້ບໍ່ໄດ້ເຂົ້າລະບົບ |
| `active` | |

＋ `price_group_prices` (ລາຄາຕໍ່ກຸ່ມ ຕໍ່ variant)

| Column | ໝາຍເຫດ |
|---|---|
| `price_group_id`, `variant_id` | FK |
| `min_qty_minor` | ຄ່າເລີ່ມ = 1 ໜ່ວຍ. ລາຄາຂັ້ນໄດ (ຊື້ຫຼາຍຖືກກວ່າ) ⚓ — MVP ໃຊ້ແຖວດຽວຕໍ່ variant. **[D-09]** |
| `price_minor`, `currency` | currency ຕ້ອງກົງກັບກຸ່ມ |
| `valid_from`, `valid_to` | null = ບໍ່ຈຳກັດ |
| `source_import_id` | ⚓ ອ້າງເຖິງການ import (P2-04) |

- Unique: (`price_group_id`, `variant_id`, `min_qty_minor`, `valid_from`).
- ການແກ້ລາຄາ ຕ້ອງມີສິດ `prices.edit`. ທຸກການປ່ຽນ ຂຽນ audit event `price.changed` ພ້ອມລາຄາເກົ່າ/ໃໝ່.
- ລາຄາທີ່ import ເປັນຊຸດ (P2-04) ຜ່ານ `approval_requests` ກ່ອນມີຜົນ.

### 3.2 ລຳດັບການຫາລາຄາ (ເຮັດໃນ server ເທົ່ານັ້ນ)
1. ລູກຄ້າເຂົ້າລະບົບ + ບໍລິສັດມີກຸ່ມລາຄາ → ລາຄາໃນ `price_group_prices` ຂອງກຸ່ມນັ້ນ ທີ່ຍັງມີຜົນ.
2. ບໍ່ມີ → ລາຄາຂອງກຸ່ມ default.
3. ບໍ່ມີ → `product_variants.price_minor`.
4. ບໍ່ມີ → `products.price_minor`.
5. ລາຄາ = 0 ຫຼື ບໍ່ມີ → "ສອບຖາມລາຄາ" (ສັ່ງຊື້ບໍ່ໄດ້, ສົ່ງ RFQ ໄດ້).
6. ແປງເປັນສະກຸນເງິນທີ່ລູກຄ້າເລືອກ (ຖ້າຕ່າງກັນ) ດ້ວຍອັດຕາຂອງມື້ນັ້ນ (3.3), round-half-up.

ຖ້າໃຊ້ລາຍການຕັດ #4 (ກຸ່ມລາຄາ → ລາຄາສະເພາະຜ່ານໃບສະເໜີລາຄາ): ຍັງສ້າງ table ໄວ້, ແຕ່ຂ້າມຂັ້ນ 1.

### 3.3 ອັດຕາແລກປ່ຽນ (P2-04) **[D-02]**
＋ `exchange_rates`

| Column | ໝາຍເຫດ |
|---|---|
| `rate_date` | ວັນທີ (ເວລາລາວ, `Asia/Vientiane`) |
| `base_currency` | `LAK` ສະເໝີ (CHECK) |
| `quote_currency` | `THB` ຫຼື `USD` |
| `rate_micro BIGINT` | ກີບ ຕໍ່ 1 ໜ່ວຍຂອງ `quote_currency`, × 1,000,000. CHECK `> 0` |
| `source_text` | ແຫຼ່ງອັດຕາ (ເຊັ່ນ ຊື່ທະນາຄານ), ທາງເລືອກ |
| `created_at`, `updated_at`, `created_by_type`, `created_by_id` | |

- Unique (`rate_date`, `quote_currency`). Accountant (ຫຼື Admin+) ປ້ອນທຸກມື້; ທຸກການປ້ອນ/ແກ້ → audit event `fx_rate.set` (ອັດຕາເກົ່າ/ໃໝ່).
- ການແປງ THB ↔ USD ຜ່ານ LAK (ສອງອັດຕາຂອງມື້ດຽວກັນ).
- **ມື້ນັ້ນບໍ່ມີອັດຕາ → checkout ເປັນ THB/USD ບໍ່ໄດ້** (ຖ້າຕ້ອງແປງ); LAK ສັ່ງໄດ້ສະເໝີ. ບໍ່ໃຊ້ອັດຕາຂອງມື້ກ່ອນແທນອັດຕະໂນມັດ.
- ອັດຕາທີ່ໃຊ້ແລ້ວ ສຳເນົາເຂົ້າເອກະສານ (`fx_rate_micro`, `fx_rate_id`) — ການແກ້ອັດຕາພາຍຫຼັງ ບໍ່ປ່ຽນເອກະສານເກົ່າ.

---

## 4. ລູກຄ້າ B2B ແລະ ບໍລິສັດ

✔ ມີແລ້ວ: `customers` (ມີ `company_name` ເປັນ text), `teams`, `customer_invitation_requests`.

### 4.1 Table ໃໝ່
＋ `companies`

| Column | ໝາຍເຫດ |
|---|---|
| `legal_name`, `trade_name` | |
| `tax_id` | ເລກປະຈຳຕົວຜູ້ເສຍອາກອນ, unique ເມື່ອບໍ່ null. ຈຳເປັນບໍ່? **[D-17]** |
| `business_type` | ⚓ ຂໍ້ຄວາມ, ທາງເລືອກ |
| `price_group_id` | FK → `price_groups`, null = ກຸ່ມ default **[D-07]** |
| `team_id`, `assigned_staff_id` | ຂອບເຂດຂໍ້ມູນ (ຄືກັບ `customers`) |
| `status` | `ACTIVE` / `SUSPENDED` |
| `billing_address_id` | FK → `customer_addresses` |
| ⚓ `credit_limit_minor`, `credit_currency`, `payment_terms_days` | null ທັງໝົດ ໃນ MVP; ບໍ່ມີໜ້າຈໍ |

- `customers.company_id` (ໃໝ່, null ໄດ້) → `companies`. ລູກຄ້າຫຼາຍຄົນ ຢູ່ບໍລິສັດດຽວກັນໄດ້.
- `customers.company_name` ເກັບໄວ້ຈົນກວ່າຈະຍ້າຍຂໍ້ມູນສຳເລັດ; ບໍ່ລຶບໃນ MVP (ການລຶບ column ຕ້ອງຂໍອະນຸມັດ).
- ການຕັ້ງກຸ່ມລາຄາໃຫ້ບໍລິສັດ ເກີດຂຶ້ນຕອນອະນຸມັດລູກຄ້າ (P3-01): ສິດ `customers.approve` + `prices.edit`? **[D-08]**
- ລູກຄ້າທົ່ວໄປ (B2C, ບໍ່ມີບໍລິສັດ): `company_id = null` → ກຸ່ມ default. **[D-16]**

### 4.2 ກຸ່ມລູກຄ້າ vs ກຸ່ມລາຄາ
tasks.md ລະບຸ "customer groups and price groups". ແນະນຳ: **ໃນ MVP ກຸ່ມລູກຄ້າ = ກຸ່ມລາຄາ** (table ດຽວ `price_groups`).
ເຫດຜົນ: ບໍ່ມີຄວາມຕ້ອງການອື່ນໃດ (ສ່ວນຫຼຸດ, ສິດ) ທີ່ຂຶ້ນກັບກຸ່ມລູກຄ້າໃນ MVP. ⚓ ຖ້າຕ້ອງການກຸ່ມແຍກ (ເຊັ່ນ ການຕະຫຼາດ) ເພີ່ມ `customer_segments` ພາຍຫຼັງ. **[D-06]**

### 4.3 ທີ່ຢູ່
＋ `customer_addresses`: `customer_id` ຫຼື `company_id` (CHECK: ອັນໃດອັນໜຶ່ງ), `label`, `recipient_name`, `phone`,
`province_id`, `district_id`, `village_id` (FK → ຂໍ້ມູນຫຼັກ), `address_line`, `landmark`, `is_default`, `active`.
- CHECK ໃນ server: ເມືອງ ຢູ່ໃນແຂວງນັ້ນ, ບ້ານ ຢູ່ໃນເມືອງນັ້ນ.
- Order ສຳເນົາທີ່ຢູ່ເປັນ snapshot (ຊື່ແຂວງ/ເມືອງ/ບ້ານ ເປັນຂໍ້ຄວາມ + id).

---

## 5. ຂໍ້ມູນຫຼັກ (master data)

＋ `provinces`: `code` (unique), `name_lo`, `name_en`, `name_th`, `sort_order`, `active`.
＋ `districts`: `province_id`, `code` (unique), ຊື່ 3 ພາສາ, `active`.
＋ `villages`: `district_id`, `code` (unique ຖ້າມີ; ບໍ່ດັ່ງນັ້ນ unique (`district_id`, `name_lo`)), ຊື່ 3 ພາສາ, `active`.
＋ `units_of_measure` (ເບິ່ງ 2.3).

- ແຫຼ່ງຂໍ້ມູນ: ລາຍຊື່ທາງການ ຂອງ ແຂວງ/ເມືອງ/ບ້ານ (seed ໃນ P1-05). ບ້ານມີຫຼາຍພັນ → seed ຈາກໄຟລ໌ CSV ດ້ວຍ `src/csv/parse.ts`. **[D-21]**
- ຂໍ້ມູນຫຼັກ ອ່ານໄດ້ທຸກຄົນ (API ສາທາລະນະ); ແກ້ໄດ້ສະເພາະ Admin.
- ✔ P1-05 (21 ທ.ວ 2026):
  - ແຂວງ 18 / ເມືອງ 148 ຈາກ HDX COD-AB (ຂໍ້ມູນຂອງ ກົມແຜນທີ່ແຫ່ງຊາດ NGD, ອັບເດດ 18 ທ.ວ 2026), ລະຫັດທາງການ (`01`, `0101`), ຊື່ລາວ + ອັງກິດ. ແຫຼ່ງ ແລະ ຈຸດທີ່ຕ້ອງກວດ: `server/prisma/master-data/SOURCES.md`; ທີມກວດ (L-10).
  - `name_th` ວ່າງໄດ້ ສຳລັບ ແຂວງ/ເມືອງ/ບ້ານ (ບໍ່ມີແຫຼ່ງທາງການພາສາໄທ) → ໜ້າຈໍພາສາໄທສະແດງຊື່ອັງກິດ. ບ້ານ: `name_en` ວ່າງໄດ້ນຳ.
  - ບ້ານ: table ສ້າງແລ້ວ ແຕ່ຍັງຫວ່າງ → ບ້ານເປັນຂໍ້ຄວາມ (D-21) ຈົນກວ່າຈະນຳເຂົ້າ `villages.csv` (L-11).
  - ເພີ່ມຈາກແບບ: `sort_order` ໃນທຸກ table; CHECK ລະຫັດ (`^[A-Z0-9]{1,16}$`) ແລະ ຊື່ບໍ່ວ່າງ; FK RESTRICT (ລຶບແຂວງທີ່ມີເມືອງບໍ່ໄດ້).
  - ນຳເຂົ້າດ້ວຍ `pnpm master:import` (ເບິ່ງກ່ອນ / ຂຽນທັງໝົດ ຫຼື ບໍ່ຂຽນເລີຍ, audit `master_data.imported` actor SYSTEM, ບໍ່ລຶບແຖວ). API: `GET /api/master/provinces`, `…/provinces/:code/districts`, `…/districts/:code/villages`, `…/units`.
  - ⚓ ຕາແສງ (ຂັ້ນລະຫວ່າງ ເມືອງ ແລະ ບ້ານ, ສ້າງແຕ່ 2025): ຍັງບໍ່ມີ table; ເພີ່ມໄດ້ພາຍຫຼັງ.

### 5.1 ຂໍ້ມູນບໍລິສັດຜູ້ຂາຍ (`company_profile`) **[D-26]**
ຂໍ້ມູນຂອງ NB LAO ທີ່ພິມໃນ header, footer ແລະ ບ່ອນລາຍເຊັນ ຂອງໃບສະເໜີລາຄາ ແລະ ໃບເກັບເງິນ. ບໍ່ຂຽນຕາຍໃນ template ຫຼື ໂຄ້ດ.
(ຢ່າສັບສົນກັບ `companies` ໃນພາກ 4 ຊຶ່ງແມ່ນບໍລິສັດ **ລູກຄ້າ**.)

＋ `company_profile` (ມີແຖວດຽວ)

| Column | ໝາຍເຫດ |
|---|---|
| `id` | uuid PK + `singleton BOOLEAN NOT NULL DEFAULT true` UNIQUE, CHECK (`singleton`) → ມີໄດ້ແຖວດຽວ |
| `legal_name_en`, `legal_name_lo` | ເຊັ່ນ "NB LAO SOLE LIMITED COMPANY" |
| `tagline` | ເຊັ່ນ "Engineering · Industrial · Energy Solutions" |
| `email` | ຄ່າເລີ່ມ (seed) **`info@nblao.com`** |
| `phone` | ເຊັ່ນ "(+856 20) 9853 9694" |
| `address_lo`, `address_en` | ຂໍ້ຄວາມ (ບໍ່ຜູກກັບ master data ເພາະພິມຕາມທີ່ຂຽນ) |
| `tax_id` | ເລກປະຈຳຕົວຜູ້ເສຍອາກອນ; ຈຳເປັນກ່ອນອອກໃບເກັບເງິນ VAT (server ກວດ, ບໍ່ແມ່ນ NOT NULL ເພື່ອໃຫ້ seed ໄດ້ກ່ອນ) |
| `signatory_name`, `signatory_title` | ຜູ້ເຊັນ ແລະ ຕຳແໜ່ງ ໃນບ່ອນ "ຜູ້ອະນຸມັດ". ຄ່າເລີ່ມ (seed): **Somdeth Hongbounyung**, **Managing Director** |
| `logo_file_key` | ໄຟລ໌ໃນ object storage (P2-03). ອັບໂຫຼດໂລໂກ້ໃໝ່ = key ໃໝ່; **ບໍ່ລຶບ ຫຼື ຂຽນທັບ** ໄຟລ໌ເກົ່າ ເພາະເອກະສານເກົ່າອ້າງເຖິງ |
| `version` | `INT`, +1 ທຸກຄັ້ງທີ່ແກ້; ໃຊ້ກັນການແກ້ທັບກັນ (`WHERE version = <ເກົ່າ>`) ແລະ ບອກວ່າເອກະສານໃຊ້ສະບັບໃດ |
| `updated_at`, `updated_by_id` | |

- **ໃຜແກ້:** Admin+ (SUPER_ADMIN, ADMIN) ໃນໜ້າ Admin › ຕັ້ງຄ່າ › ຂໍ້ມູນບໍລິສັດ. Permission ໃໝ່ `company_profile.edit` (✅ ຢືນຢັນ 11 ທ.ວ)
  (ບໍ່ໃຊ້ `settings.write` ທີ່ມີຢູ່ ເພາະມັນເປັນຂອງ SUPER_ADMIN ເທົ່ານັ້ນ). ທຸກຄົນທີ່ເຂົ້າ Admin ອ່ານໄດ້.
- **Audit:** ທຸກການແກ້ຂຽນ `company_profile.changed` (ໝວດ `SECURITY`, ເພາະເປັນຂໍ້ມູນຜູ້ຂາຍໃນເອກະສານທາງການ) ພ້ອມ column ທີ່ປ່ຽນ, ຄ່າເກົ່າ ແລະ ຄ່າໃໝ່, `version`.
- **Snapshot:** ຕອນ **ສ້າງ** ໃບສະເໜີລາຄາ (ແຕ່ລະ revision) ແລະ ຕອນ **ອອກ** ໃບເກັບເງິນ, server ສຳເນົາຄ່າປັດຈຸບັນໃສ່ເອກະສານ (ເບິ່ງ 8.2 ແລະ 12).
  PDF ແລະ Excel ໃຊ້ຄ່າ snapshot ເທົ່ານັ້ນ; ແກ້ `company_profile` ພາຍຫຼັງ ບໍ່ປ່ຽນເອກະສານເກົ່າ.
  ໃບສະເໜີລາຄາ `DRAFT` ມີປຸ່ມ "ໃຊ້ຂໍ້ມູນບໍລິສັດລ່າສຸດ" (ສຳເນົາໃໝ່) ກ່ອນສົ່ງ.
- **Seed (migration):** ຂໍ້ມູນໃນ header ຂອງ PDF ຕົວຢ່າງ P0-05 (email `info@nblao.com`) + ຜູ້ເຊັນ Somdeth Hongbounyung, Managing Director (ຢືນຢັນ 11 ທ.ວ 2026).
  `tax_id` ແລະ ທີ່ຢູ່: ⏳ ລໍຂໍ້ມູນຈາກບໍລິສັດ — ຕ້ອງມີກ່ອນ P3-06 (ໃສ່ໃນ seed ຖ້າໄດ້ທັນ, ບໍ່ດັ່ງນັ້ນ Admin ປ້ອນ ກ່ອນສົ່ງເອກະສານທຳອິດ).

---

## 6. ສະຕັອກ (stock ledger)

ກົດທີ່ບໍ່ປ່ຽນ: **ສະຕັອກປ່ຽນໄດ້ສະເພາະຜ່ານການເຄື່ອນໄຫວ (movement) ເທົ່ານັ້ນ — ບໍ່ແກ້ຈຳນວນໂດຍກົງ.**

### 6.1 Table
＋ `warehouses`: `code` (unique), `name_lo`, `name_en`, `address`, `province_id`, `is_pickup_point`, `active`.
MVP ແນະນຳ: ສາງດຽວ ແຕ່ອອກແບບໃຫ້ຫຼາຍສາງໄດ້. **[D-11]**

＋ `stock_movements` (append-only, trigger ປະຕິເສດ UPDATE/DELETE)

| Column | ໝາຍເຫດ |
|---|---|
| `warehouse_id`, `variant_id` | FK |
| `qty_delta_minor BIGINT` | ບວກ = ເຂົ້າ, ລົບ = ອອກ. CHECK `<> 0` |
| `reason` | enum `stock_movement_reason` (ລຸ່ມນີ້) |
| `ref_type`, `ref_id` | ເອກະສານຕົ້ນທາງ (`ORDER`, `STOCK_ADJUSTMENT`, `TRANSFER`, ⚓ `PURCHASE_RECEIPT`) |
| `note` | |
| `unit_cost_minor`, `cost_currency` | ⚓ null ໄດ້; ໃຊ້ຖ້າເລືອກ [D-10] = ລາຄາທຶນ |
| `balance_after_minor` | ຍອດຄົງເຫຼືອຫຼັງການເຄື່ອນໄຫວນີ້ (ຊ່ວຍກວດ ແລະ ລາຍງານ) |
| `created_at`, `created_by_type`, `created_by_id` | ບໍ່ມີ `updated_at` |

Enum `stock_movement_reason`:
- `OPENING` — ຍອດຍົກມາ (ນັບສະຕັອກ L-03)
- `SALE` — ຕັດສະຕັອກຕອນສົ່ງສິນຄ້າ/ມອບໃຫ້ລູກຄ້າ
- `CANCEL_RETURN` — ຄືນເຂົ້າສະຕັອກເມື່ອຍົກເລີກ order ທີ່ຕັດແລ້ວ
- `ADJUSTMENT_IN` / `ADJUSTMENT_OUT` — ປັບຫຼັງອະນຸມັດ
- `TRANSFER_IN` / `TRANSFER_OUT` — ຍ້າຍລະຫວ່າງສາງ (ຄູ່ກັນ, `ref_id` ດຽວກັນ)
- ⚓ `PURCHASE_RECEIPT` — ຮັບສິນຄ້າຈາກ PO (MVP+)
- ⚓ `CUSTOMER_RETURN` — ໂມດູນຄືນສິນຄ້າ (MVP+)

＋ `stock_balances` (cache, ອັບເດດໃນ transaction ດຽວກັບ movement)

| Column | ໝາຍເຫດ |
|---|---|
| PK (`warehouse_id`, `variant_id`) | |
| `on_hand_minor` | = SUM(`qty_delta_minor`) |
| `reserved_minor` | = SUM ຂອງການຈອງທີ່ຍັງ ACTIVE |
| `updated_at` | |

- `available = on_hand − reserved`. CHECK `on_hand_minor >= 0` ຖ້າບໍ່ອະນຸຍາດສະຕັອກຕິດລົບ. **[D-13]**
- ການຂຽນ movement: `SELECT … FOR UPDATE` ແຖວ balance → ກວດ → INSERT movement → UPDATE balance, ໃນ transaction ດຽວ.
- ມີຄຳສັ່ງກວດ (test + script) ວ່າ `stock_balances.on_hand_minor` = SUM ຂອງ ledger ສະເໝີ.

＋ `stock_reservations` (ຈອງສິນຄ້າໃຫ້ order ທີ່ຍັງບໍ່ສົ່ງ)

| Column | ໝາຍເຫດ |
|---|---|
| `order_line_id`, `warehouse_id`, `variant_id`, `qty_minor` | |
| `status` | `ACTIVE` / `CONSUMED` (ກາຍເປັນ SALE) / `RELEASED` (ຍົກເລີກ/ໝົດອາຍຸ) |
| `expires_at` | null = ບໍ່ໝົດອາຍຸ **[D-12]** |

ເຫດຜົນທີ່ແຍກການຈອງອອກຈາກ ledger: ການຈອງບໍ່ແມ່ນການເຄື່ອນໄຫວຂອງສິນຄ້າຈິງ; ledger ສະແດງສະເພາະສິນຄ້າທີ່ເຂົ້າ/ອອກສາງແທ້.

### 6.2 ການປັບສະຕັອກ + ການອະນຸມັດ
＋ `stock_adjustments`

| Column | ໝາຍເຫດ |
|---|---|
| `number` | ເຊັ່ນ `ADJ-2027-00012` |
| `warehouse_id`, `reason_code` (`COUNT`, `DAMAGE`, `LOSS`, `FOUND`, `OTHER`), `note` | |
| `status` | `DRAFT` / `PENDING_APPROVAL` / `APPROVED` / `REJECTED` / `POSTED` |
| `value_lak_minor` | ມູນຄ່າລວມ (ຄ່າສົມບູນ) ເປັນກີບ, ໃຊ້ກວດເກນ |
| `approval_request_id` | FK → `approval_requests`, null ຖ້າບໍ່ເຖິງເກນ |
| `posted_at` | ເວລາທີ່ສ້າງ movement |

＋ `stock_adjustment_lines`: `adjustment_id`, `variant_id`, `qty_delta_minor`, `unit_value_minor`, `currency`.

- ເກນ: ມູນຄ່າ > 1,000,000 ກີບ → ຕ້ອງໃຫ້ Manager (ຫຼື ສູງກວ່າ) ອະນຸມັດ, ແລະ ຜູ້ອະນຸມັດ ≠ ຜູ້ຂໍ. ມູນຄ່າຄິດຈາກ **[D-10]**.
- ເມື່ອອະນຸມັດ: ສ້າງ movement `ADJUSTMENT_IN/OUT` ໃນ transaction ດຽວກັນ → `POSTED`.

---

## 7. ການອະນຸມັດ (approvals, ແບບທົ່ວໄປ)

＋ `approval_requests`

| Column | ໝາຍເຫດ |
|---|---|
| `type` | enum: `STOCK_ADJUSTMENT`, `QUOTATION_DISCOUNT`, `PRICE_IMPORT`, `PRODUCT_IMPORT`, `ORDER_CANCEL_AFTER_PAYMENT`, ⚓ `CREDIT_LIMIT` |
| `subject_type`, `subject_id` | ເອກະສານທີ່ກ່ຽວຂ້ອງ |
| `payload` | `jsonb` snapshot ຂອງສິ່ງທີ່ຂໍ (ເຊັ່ນ ມູນຄ່າ, % ສ່ວນຫຼຸດ) — ບໍ່ມີຂໍ້ມູນລັບ |
| `required_role` | ໜ້າທີ່ຕ່ຳສຸດທີ່ອະນຸມັດໄດ້ (`MANAGER`, `ADMIN`, …) |
| `status` | `PENDING` / `APPROVED` / `REJECTED` / `CANCELLED` |
| `requested_by_id`, `requested_at` | |
| `decided_by_id`, `decided_at`, `decision_note` | CHECK `decided_by_id <> requested_by_id` |
| `team_id` | ສຳເນົາໄວ້ ເພື່ອຈຳກັດຂອບເຂດ Manager |

- ການຕັດສິນ: conditional update `WHERE status = 'PENDING'` (ອ້າງສິດແບບ atomic ຄືກັບ invitation requests).
- ຕ້ອງການ 2FA step-up ສຳລັບການຕັດສິນ (ຄືກັບການອະນຸມັດລູກຄ້າ).
- ທຸກການຂໍ ແລະ ຕັດສິນ → audit event.
- ຕາຕະລາງດຽວ ພ້ອມ column ການຕັດສິນ (ບໍ່ແຍກ table `approval_decisions`) ເພາະ MVP ມີຜູ້ອະນຸມັດຄົນດຽວຕໍ່ຄຳຂໍ. ⚓ ຫຼາຍຂັ້ນ → ແຍກ table ພາຍຫຼັງ.

---

## 8. RFQ → ໃບສະເໜີລາຄາ

### 8.1 RFQ
＋ `rfqs`: `number` (`RFQ-2027-00001`), `customer_id`, `company_id`, `status`
(`SUBMITTED` / `IN_REVIEW` / `QUOTED` / `CLOSED` / `CANCELLED`), `assigned_staff_id`, `team_id`, `customer_note`,
`requested_currency`, `delivery_address_id?`, `created_*`, `updated_at`.

＋ `rfq_lines`: `rfq_id`, `variant_id?` (null = ສິນຄ້າທີ່ບໍ່ມີໃນລະບົບ), `free_text_description`, `qty_minor`, `unit_id`, `note`.
- ຮອງຮັບ RFQ ເກົ່າ (legacy) ທີ່ບັນທຶກໃນ browser: ນຳເຂົ້າເປັນ `free_text_description` + `product_legacy_id`.

### 8.2 ໃບສະເໜີລາຄາ
＋ `quotations`

| Column | ໝາຍເຫດ |
|---|---|
| `number`, `revision` | ຮູບແບບ `NBL-Q-YYMM-NNN` (ເຊັ່ນ `NBL-Q-2611-003`), ເລີ່ມນັບໃໝ່ທຸກເດືອນ. Unique (`number`, `revision`). ແກ້ຫຼັງສົ່ງ = revision ໃໝ່ (ເລກດຽວກັນ), ອັນເກົ່າ → `SUPERSEDED` ຕອນ revision ໃໝ່ຖືກສົ່ງ (ເບິ່ງ "ການແກ້ໃບສະເໜີລາຄາ") |
| `rfq_id?` | ສ້າງຈາກ RFQ ຫຼື ສ້າງເອງ |
| `previous_revision_id?` | revision ກ່ອນໜ້າ (null ສຳລັບ revision 0) |
| `customer_id`, `company_id`, buyer snapshot (`buyer_name`, `buyer_tax_id`, `buyer_address_text`) | |
| ຜູ້ຂາຍ snapshot: `seller_snapshot` (jsonb: ຊື່, tagline, email, ເບີໂທ, ທີ່ຢູ່, ເລກຜູ້ເສຍອາກອນ, ຜູ້ເຊັນ + ຕຳແໜ່ງ, `logo_file_key`), `company_profile_version` | ສຳເນົາຈາກ `company_profile` ຕອນສ້າງ (5.1) **[D-26]** |
| `currency` | LAK / THB / USD ຕາມທີ່ພະນັກງານເລືອກ; ຖ້າແປງຈາກລາຄາຕົ້ນທາງ ເກັບ `fx_rate_micro` (ຄືກັບ order) |
| `status` | `DRAFT` / `PENDING_APPROVAL` / `APPROVED` / `SENT` / `ACCEPTED` / `REJECTED` / `EXPIRED` / `SUPERSEDED` / `CANCELLED` |
| `valid_until` | ຄ່າເລີ່ມ = ວັນອອກ + 60 ມື້; ແກ້ໄດ້ຕໍ່ໃບ **[D-14]** |
| `subtotal_minor`, `discount_minor`, `shipping_fee_minor`, `vat_rate_bp`, `vat_minor`, `total_minor` | |
| `prices_include_vat` | ຄ່າເລີ່ມ `false` (ລາຄາບໍ່ລວມ VAT) **[D-03]** |
| `payment_terms_text` | ເຊັ່ນ "Credit 30 days" — **ຂໍ້ຄວາມເທົ່ານັ້ນ**; ບໍ່ມີລະບົບ credit ໃນ MVP |
| `delivery_terms_text` | ເຊັ່ນ "DDP – site" — ຂໍ້ຄວາມເທົ່ານັ້ນ |
| `scope_text`, `inclusions_text`, `exclusions_text` | ຂອບເຂດວຽກ, ສິ່ງທີ່ລວມ / ບໍ່ລວມ — ຂໍ້ຄວາມ, ສະແດງໃນ PDF |
| `max_discount_bp` | ສ່ວນຫຼຸດສູງສຸດໃນເອກະສານ, ໃຊ້ກວດເກນອະນຸມັດ |
| `approval_request_id?` | ເມື່ອສ່ວນຫຼຸດເກີນເກນຂອງໜ້າທີ່ (`discount_approval_thresholds`) **[D-15]** |
| `pdf_file_key?`, `sent_at`, `sent_by_id` | PDF ເກັບໃນ object storage (P2-03) |
| `assigned_staff_id`, `team_id` | ຂອບເຂດ |

＋ `quotation_lines`: `quotation_id`, `line_no`, `variant_id?`, snapshot (`sku`, `name`, `unit_code`), `qty_minor`,
`list_price_minor` (ລາຄາຕາມກຸ່ມ ໃນເວລານັ້ນ), `unit_price_minor` (ລາຄາສະເໜີ), `discount_bp`, `line_total_minor`, `lead_time_text`,
`source_currency`, `source_unit_price_minor` (ຖ້າແປງສະກຸນ).

＋ `quotation_sequences`: `prefix` (`NBL-Q`), `period` (`YYMM`, ເຊັ່ນ `2611`), `next_number`. PK (`prefix`, `period`).
ອອກເລກດ້ວຍ `SELECT … FOR UPDATE` (ຄືກັບໃບເກັບເງິນ). `NNN` ເປັນ 3 ຕົວເລກ; ເກີນ 999 ໃນເດືອນດຽວ → ຂະຫຍາຍເປັນ 4 ຕົວ (ບໍ່ປະຕິເສດ).

＋ `discount_approval_thresholds` (ຕັ້ງຄ່າໄດ້, ບໍ່ hard-code) **[D-15]**: `role` (unique), `max_discount_bp`, `active`, `created_*`, `updated_at`.
- ຄ່າເລີ່ມ (seed): SALES = 500 (5%), MANAGER = 1000 (10%), ADMIN / SUPER_ADMIN = ບໍ່ຈຳກັດ (null).
- ແກ້ໄດ້ສະເພາະ Admin+ ພ້ອມ audit event `discount_threshold.changed`.
- ສ່ວນຫຼຸດເກີນເກນຂອງຜູ້ສ້າງ → `approval_requests` (`QUOTATION_DISCOUNT`), `required_role` = ໜ້າທີ່ຕ່ຳສຸດທີ່ເກນພໍ.

**ການແກ້ໃບສະເໜີລາຄາ** **[D-27]**
- **`DRAFT`:** ແກ້ໄດ້ທຸກຢ່າງໃນລະບົບ (ລາຍການ, ລາຄາ, ສ່ວນຫຼຸດ, ເງື່ອນໄຂ, ອາຍຸ) ໂດຍຜູ້ທີ່ມີ `quotes.write` ໃນຂອບເຂດຂອງຕົນ. ຄິດຍອດໃໝ່ທຸກຄັ້ງໃນ server.
- **`PENDING_APPROVAL` / `APPROVED`:** ແກ້ບໍ່ໄດ້ໂດຍກົງ. "ກັບໄປແກ້" → `DRAFT`; ຄຳຂໍອະນຸມັດທີ່ຄ້າງ → `CANCELLED`;
  ຖ້າຫຼັງແກ້ ສ່ວນຫຼຸດຍັງເກີນເກນ ຕ້ອງຂໍອະນຸມັດໃໝ່ (ການອະນຸມັດເກົ່າບໍ່ໃຊ້ກັບເນື້ອໃນໃໝ່).
- **`SENT` ແລະ ຫຼັງຈາກນັ້ນ:** ເນື້ອໃນ **ແກ້ບໍ່ໄດ້**. ການແກ້ = **revision ໃໝ່**:
  - ສ້າງແຖວໃໝ່ ເລກດຽວກັນ, `revision + 1`, `previous_revision_id` = ອັນເກົ່າ, `status = DRAFT`, ສຳເນົາລາຍການທັງໝົດ, snapshot ຜູ້ຂາຍ ຈາກ `company_profile` ປັດຈຸບັນ.
  - ເລກທີ່ສະແດງ: `NBL-Q-2612-001` (revision 0), `NBL-Q-2612-001 Rev.1`, … (ຮູບແບບການສະແດງ ຕັດສິນໃນ P3-06).
  - ອັນເກົ່າ → `SUPERSEDED` **ຕອນ revision ໃໝ່ຖືກສົ່ງ** (ບໍ່ແມ່ນຕອນສ້າງຮ່າງ), ເພື່ອໃຫ້ໃບທີ່ລູກຄ້າຖືຢູ່ ຍັງໃຊ້ໄດ້ ຈົນກວ່າຈະໄດ້ໃບໃໝ່.
  - ມີ revision `DRAFT` ທີ່ເປີດຢູ່ໄດ້ ບໍ່ເກີນໜຶ່ງ ຕໍ່ເລກ (partial unique index ເທິງ `number` WHERE `status = 'DRAFT'`).
  - ໃບທີ່ `ACCEPTED` (ປ່ຽນເປັນ order ແລ້ວ) ອອກ revision ໃໝ່ບໍ່ໄດ້.
- **ບັງຄັບໃນຖານຂໍ້ມູນ:** trigger ປະຕິເສດການແກ້ column ເນື້ອໃນ ຂອງ `quotations` ແລະ `quotation_lines` ເມື່ອ status ບໍ່ແມ່ນ `DRAFT`
  (ການປ່ຽນ status, `sent_*`, `pdf_file_key` ຍັງເຮັດໄດ້) — ແບບດຽວກັບ `invoices`.
- **Audit:** `quotation.revised` (ເລກ, revision ເກົ່າ → ໃໝ່) ນອກເໜືອຈາກ event ທີ່ມີແລ້ວ.

### 8.3 ປ່ຽນເປັນ order
- ລູກຄ້າຍອມຮັບ (ຫຼື ພະນັກງານບັນທຶກແທນ) → `ACCEPTED` → ສ້າງ order ດ້ວຍ `orders.quotation_id` ແລະ ລາຄາຈາກ quotation lines (ບໍ່ຄິດລາຄາໃໝ່).
- ໃບສະເໜີລາຄາໜຶ່ງ (revision ໜຶ່ງ) ປ່ຽນເປັນ order ໄດ້ຄັ້ງດຽວ (unique `orders.quotation_id`).
- ໝົດອາຍຸ (`valid_until` ຜ່ານໄປ) → ປ່ຽນບໍ່ໄດ້; ຕ້ອງອອກ revision ໃໝ່.

### 8.4 Export Excel (.xlsx) ຂອງໃບສະເໜີລາຄາ (P3-06) **[D-28]**
- **Export ເທົ່ານັ້ນ (ອ່ານຢ່າງດຽວ):** ສ້າງ .xlsx ຈາກຂໍ້ມູນທີ່ເກັບໃນ `quotations` / `quotation_lines` (snapshot), ເນື້ອໃນດຽວກັບ PDF:
  header ຜູ້ຂາຍ, ລູກຄ້າ, ລາຍການ, ຍອດລວມ, ເງື່ອນໄຂ. ບໍ່ມີ table ໃໝ່; ສ້າງຕອນຂໍ (ບໍ່ເກັບໄຟລ໌).
- ໄຟລ໌ Excel ບໍ່ແມ່ນຂໍ້ມູນຕົ້ນສະບັບ: ການແກ້ໃນ Excel **ບໍ່ກັບເຂົ້າລະບົບ**. Import ລາຍການຈາກ Excel ເຂົ້າຮ່າງ = MVP+ **[D-29]**.
- ເງິນ: ແປງຈາກ minor units ດ້ວຍ `decimals` ຂອງສະກຸນເງິນ (ບໍ່ຜ່ານ float ໃນ server), ຂຽນເປັນຕົວເລກ + number format ຕາມສະກຸນ; ຍອດລວມເປັນຄ່າ (ບໍ່ແມ່ນສູດ) ເພື່ອໃຫ້ກົງກັບ PDF.
- ຄວາມປອດໄພ: ຂໍ້ຄວາມທຸກ cell ທີ່ຂຶ້ນຕົ້ນດ້ວຍ `=`, `+`, `-`, `@` ຕ້ອງ escape (ກັນ formula injection).
- ສິດ: permission ໃໝ່ `quotes.export` (SALES ສະເພາະໃບຂອງຕົນ, MANAGER, ADMIN+; ✅ ຢືນຢັນ 11 ທ.ວ). ທຸກການ export ຂຽນ `quotation.exported` (OPERATIONAL).

---

## 9. Cart ແລະ order

### 9.1 Cart (P3-02)
＋ `carts`: `customer_id` (unique ສຳລັບ cart ທີ່ໃຊ້ຢູ່), `currency` (ສະກຸນທີ່ລູກຄ້າເລືອກ), `updated_at`.
＋ `cart_items`: `cart_id`, `variant_id`, `qty_minor`, `added_at`. Unique (`cart_id`, `variant_id`).
- Cart ບໍ່ເກັບລາຄາ: ຄິດລາຄາໃໝ່ທຸກຄັ້ງທີ່ເປີດ (ຕາມ 3.2), ສະແດງເປັນສະກຸນທີ່ເລືອກ. ລາຄາ ແລະ ອັດຕາແລກປ່ຽນ ຖືກ "ແຊ່ແຂງ" ຕອນສ້າງ order ເທົ່ານັ້ນ.
- ⚓ cart ຂອງຜູ້ບໍ່ໄດ້ເຂົ້າລະບົບ ຍັງຢູ່ໃນ browser; ລວມເຂົ້າ server ຕອນເຂົ້າລະບົບ.

### 9.2 Order
＋ `orders`

| Column | ໝາຍເຫດ |
|---|---|
| `number` | ເຊັ່ນ `SO-2027-000123` (sequence, ອາດມີຊ່ອງວ່າງ — ບໍ່ເປັນຫຍັງ ສຳລັບ order) |
| `customer_id`, `company_id?`, `quotation_id?` (unique) | |
| `channel` | `WEB` / `QUOTATION` / `STAFF` (ພະນັກງານສ້າງແທນ) |
| `status` | ລຸ່ມນີ້ |
| `payment_status` | `UNPAID` / `PARTIALLY_PAID` / `PAID` / `REFUND_PENDING` ⚓ — ຄິດຈາກ payments |
| `currency`, `price_group_id` (snapshot) | currency = LAK / THB / USD ຕາມທີ່ລູກຄ້າເລືອກ **[D-01]** |
| `fx_rate_id?`, `fx_rate_micro?` | ອັດຕາຂອງມື້ checkout (ກີບ ຕໍ່ 1 ໜ່ວຍ); null ເມື່ອບໍ່ມີການແປງ **[D-02]** |
| `total_lak_minor` | ຍອດລວມເປັນກີບ (= `total_minor` ເມື່ອ currency = LAK); ໃຊ້ເກນ ແລະ ລາຍງານ |
| `subtotal_minor`, `discount_minor`, `shipping_fee_minor`, `vat_rate_bp`, `vat_minor`, `total_minor` | CHECK ຜົນລວມຖືກຕ້ອງ |
| `prices_include_vat` | |
| `fulfilment_method` | `DELIVERY` / `PICKUP` / `CARRIER_BRANCH` (enum `FulfilmentMethod`, P1-06) |
| `carrier_id?`, `carrier_branch_text?` | CARRIER_BRANCH: ບໍລິສັດ ແລະ ຊື່ສາຂາທີ່ລູກຄ້າພິມ (snapshot) |
| `shipping_address_snapshot` (jsonb) + `shipping_province_id`, `shipping_district_id` | |
| `pickup_point_id?` | |
| `shipping_zone_id?`, `shipping_rate_id?` | snapshot ອ້າງອີງ |
| `buyer_name`, `buyer_phone`, `buyer_tax_id`, `buyer_company_name` | snapshot |
| `customer_note`, `internal_note` | `internal_note` ບໍ່ສົ່ງໃຫ້ລູກຄ້າ |
| `idempotency_key` | unique (`customer_id`, `idempotency_key`): ກົດ "ສັ່ງຊື້" ສອງເທື່ອ = order ດຽວ |
| `placed_at`, `confirmed_at`, `cancelled_at`, `cancel_reason` | |
| `assigned_staff_id`, `team_id` | ຂອບເຂດຂໍ້ມູນ |

ສະຖານະ order (`order_status`):

```mermaid
stateDiagram-v2
    [*] --> PENDING_PAYMENT: ສ້າງ order (ໂອນ/QR)
    [*] --> PENDING_CONFIRMATION: ສ້າງ order (COD)
    PENDING_PAYMENT --> PENDING_CONFIRMATION: ຢືນຢັນການຊຳລະແລ້ວ
    PENDING_CONFIRMATION --> CONFIRMED: ພະນັກງານຢືນຢັນ
    CONFIRMED --> PACKING
    PACKING --> SHIPPED: ຈັດສົ່ງ (ຕັດສະຕັອກ SALE)
    PACKING --> READY_FOR_PICKUP: ຮັບເອງ
    SHIPPED --> DELIVERED
    READY_FOR_PICKUP --> DELIVERED: ລູກຄ້າຮັບແລ້ວ (ຕັດສະຕັອກ SALE)
    DELIVERED --> COMPLETED: COD ເກັບເງິນແລ້ວ / ປິດ
    PENDING_PAYMENT --> CANCELLED
    PENDING_CONFIRMATION --> CANCELLED
    CONFIRMED --> CANCELLED
    PACKING --> CANCELLED
    CANCELLED --> [*]
    COMPLETED --> [*]
```

- ການຈອງສະຕັອກ: ເກີດຕອນສ້າງ order (ແນະນຳ). **[D-12]**
- ຍົກເລີກກ່ອນສົ່ງ: ປ່ອຍການຈອງ (`RELEASED`). ຍົກເລີກຫຼັງຕັດສະຕັອກ (MVP ບໍ່ອະນຸຍາດ — ຕ້ອງໃຊ້ໂມດູນຄືນສິນຄ້າ ⚓). ຍົກເລີກຫຼັງຈ່າຍເງິນແລ້ວ → ຕ້ອງອະນຸມັດ (`ORDER_CANCEL_AFTER_PAYMENT`) ແລະ ຄືນເງິນນອກລະບົບ ⚓.

＋ `order_lines`: `order_id`, `line_no`, `variant_id`, snapshot (`sku`, `name`, `name_lo`, `unit_code`),
`qty_minor`, `list_price_minor`, `unit_price_minor`, `discount_bp`, `discount_minor`, `line_subtotal_minor`, `vat_minor`, `line_total_minor`, `quotation_line_id?`,
`source_currency`, `source_unit_price_minor`, `fx_rate_micro?` (ລາຄາຕົ້ນທາງກ່ອນແປງ — ກວດຄືນໄດ້ວ່າຄິດຖືກ).

ກົດ checkout ກ່ຽວກັບສະກຸນເງິນ:
- ຕ້ອງແປງ ແຕ່ມື້ນັ້ນບໍ່ມີອັດຕາ → ປະຕິເສດ (`409 fx_rate_unavailable`), ແນະນຳໃຫ້ເລືອກ LAK.
- order ທີ່ບໍ່ແມ່ນ LAK ເລືອກ COD ບໍ່ໄດ້ **[D-22]**.

＋ `order_status_history`: `order_id`, `from_status`, `to_status`, `note`, `created_at`, `created_by_type`, `created_by_id` (append-only).

---

## 10. ການຊຳລະ (ໂອນ / QR / COD)

＋ `payments`

| Column | ໝາຍເຫດ |
|---|---|
| `order_id` | FK; ໜຶ່ງ order ມີຫຼາຍການຊຳລະໄດ້ (ຖ້າອະນຸຍາດຈ່າຍບາງສ່ວນ **[D-24]**) |
| `method` | `BANK_TRANSFER` / `QR` / `COD` |
| `status` | `AWAITING_SLIP` → `SUBMITTED` → `VERIFIED` ຫຼື `REJECTED`; COD: `AWAITING_COLLECTION` → `COLLECTED` → `VERIFIED`; `CANCELLED` |
| `amount_minor`, `currency` | ຕ້ອງກົງສະກຸນເງິນກັບ order. CHECK `method <> 'COD' OR currency = 'LAK'` (COD ຮັບເປັນກີບເທົ່ານັ້ນ **[D-22]**) |
| `bank_account_id?` | ບັນຊີຮັບເງິນຂອງບໍລິສັດ |
| `payer_reference` | ເລກອ້າງອີງທະນາຄານ (ສະແດງບາງສ່ວນເທົ່ານັ້ນ ໃນລາຍງານ) |
| `paid_at` | ເວລາໂອນ ຕາມສະລິບ |
| `submitted_at`, `verified_at`, `verified_by_id`, `rejected_reason` | `verified_by_id` ຕ້ອງເປັນ ACCOUNTANT / ADMIN / SUPER_ADMIN |
| `collected_by_id`, `collected_at` | COD: ຜູ້ເກັບເງິນ **[D-22]** |

＋ `payment_attachments`: `payment_id`, `file_key` (object storage, ບໍ່ສາທາລະນະ), `content_type`, `size_bytes`, `sha256` (ກັນສະລິບຊ້ຳ), `uploaded_by_type/id`, `created_at`.
- ສະລິບດຽວກັນ (sha256 ຊ້ຳ) ໃນ order ອື່ນ → ເຕືອນ Accountant (ບໍ່ປະຕິເສດອັດຕະໂນມັດ).

＋ `bank_accounts` (ບັນຊີຮັບເງິນຂອງບໍລິສັດ): `bank_name`, `account_name`, `account_number_masked`, `currency`, `qr_image_key?`, `active`.
- QR ແບບຄົງທີ່ (ຮູບ QR ຂອງບັນຊີ) ໃນ MVP; QR ແບບໄດນາມິກ (ຈຳນວນເງິນໃນ QR) ຂຶ້ນກັບທະນາຄານ. **[D-23]**
- ໜ້າຊຳລະ ສະແດງສະເພາະບັນຊີ (ແລະ QR) ທີ່ `currency` ກົງກັບ order. ຖ້າບໍ່ມີ QR ສຳລັບສະກຸນນັ້ນ → ສະແດງຂໍ້ມູນບັນຊີສຳລັບໂອນ + ອັບໂຫຼດສະລິບ.
  ຖ້າບໍ່ມີບັນຊີສະກຸນນັ້ນເລີຍ → checkout ເປັນສະກຸນນັ້ນບໍ່ໄດ້.

- ⚓ ການຄືນເງິນ: `payments.refunded_minor`, ສິດ `payments.refund` ມີແລ້ວ, ບໍ່ມີໜ້າຈໍໃນ MVP.

---

## 11. ການຂົນສົ່ງ

ສ້າງໃນ P1-06 ✔ (`server/src/shipping/`, ໜ້າ Admin › ຈັດການການຂົນສົ່ງ). **ບໍ່ seed ຕົວເລກ:** Admin ປ້ອນເຂດ, ຄ່າສົ່ງ, ຈຸດຮັບເອງ ແລະ ບໍລິສັດຂົນສົ່ງເອງ (ຄຳຖາມສຳລັບບໍລິສັດ: `docs/plan/shipping-questions.md`).

ວິທີຮັບສິນຄ້າ 3 ແບບ (enum `FulfilmentMethod`):

| ລະຫັດ | ຄວາມໝາຍ | ລູກຄ້າເຫັນເມື່ອ |
|---|---|---|
| `DELIVERY` | NB LAO ສົ່ງເຖິງທີ່ຢູ່/ໜ້າງານ | ເຂດຂອງທີ່ຢູ່ເປີດ DELIVERY. ເຂດທີ່ປິດ → ບໍ່ເຫັນ. ບໍ່ມີເຂດ ຫຼື ບໍ່ມີຄ່າສົ່ງ → "ຕິດຕໍ່ເພື່ອສອບຖາມຄ່າສົ່ງ" |
| `PICKUP` | ຮັບທີ່ຈຸດຂອງ NB LAO (ຟຣີ) | ເປີດ `pickup_enabled` ແລະ ມີຈຸດທີ່ເປີດໃຊ້ຢ່າງໜ້ອຍ 1 ຈຸດ |
| `CARRIER_BRANCH` | ຝາກບໍລິສັດຂົນສົ່ງ, ລູກຄ້າຮັບທີ່ສາຂາ | ມີບໍລິສັດທີ່ເປີດໃຊ້ ແລະ ເຂດບໍ່ໄດ້ປິດ (`carrier_enabled`). ລູກຄ້າເລືອກບໍລິສັດ ແລະ ພິມຊື່ສາຂາເປັນຂໍ້ຄວາມ (P3-03) |

ທຸກ table ມີ `active`, `sort_order`, `version` (ກັນການແກ້ທັບກັນ: version ບໍ່ກົງ → 409), `created_at`, `updated_at`, `updated_by_id` (ບໍ່ມີ FK, ຄືກັບ `staff_users.created_by_id`; ປະຫວັດເຕັມຢູ່ audit). ບໍ່ລຶບແຖວ: ເຊົາໃຊ້ = `active = false`.

＋ `shipping_zones`: `code` (unique, `^[A-Z0-9_-]{1,32}$`), `name_lo`, `name_en`, `name_th?`, `delivery_enabled` (ເລີ່ມ false), `carrier_enabled` (ເລີ່ມ true), `is_remote` (ປ້າຍ "ເຂດຫ່າງໄກ").
＋ `shipping_zone_areas`: `zone_id`, `province_id`, `district_id?` (null = ທັງແຂວງ).
- ແຕ່ລະພື້ນທີ່ຢູ່ໄດ້ເຂດດຽວ: unique `district_id`, ແລະ unique (`province_id`, `district_id`) NULLS NOT DISTINCT (ທັງແຂວງ ໄດ້ເຂດດຽວ).
- ເມືອງທີ່ຢູ່ໃນເຂດຂອງຕົນເອງ ຊະນະແຂວງ. Server ກວດວ່າເມືອງຢູ່ໃນແຂວງນັ້ນ.

＋ `shipping_rates`

| Column | ໝາຍເຫດ |
|---|---|
| `zone_id`, `method` | method = `DELIVERY` ຫຼື `CARRIER_BRANCH` (CHECK: ບໍ່ແມ່ນ PICKUP) |
| `carrier_id?` | null = ຄ່າສົ່ງທົ່ວໄປ (ທຸກບໍລິສັດ). CHECK: `DELIVERY` ຕ້ອງມີ `carrier_id` null |
| `min_weight_grams` (0), `max_weight_grams?` | ຊ່ວງ [min, max); null = ບໍ່ຈຳກັດ **[D-18]** |
| `fee_minor`, `currency` | CHECK ≥ 0; currency ∈ LAK/THB/USD **[D-01]** |
| `free_from_minor?` | ສົ່ງຟຣີເມື່ອຍອດສິນຄ້າເຖິງ (ສະເພາະສະກຸນດຽວກັນ; ການແປງສະກຸນ = P3-03) |
| `valid_from`, `valid_to?` | CHECK valid_from < valid_to |

- ຄ່າສົ່ງທີ່ເປີດໃຊ້ ຫ້າມຊ້ອນກັນ: ເຂດ + method + **carrier_id (null ນັບເປັນກຸ່ມຂອງມັນເອງ)** + ຊ່ວງນ້ຳໜັກ + ຊ່ວງເວລາ. ກວດໃນ transaction ທີ່ lock ແຖວເຂດ (`409 rate_overlap`).
- ຫ້າມປ່ຽນ zone / method / carrier ຂອງ rate: ປິດໃຊ້ ແລ້ວສ້າງໃໝ່.

＋ `pickup_points`: `code`, `name_lo`, `name_en`, `name_th?`, `address_lo`, `address_en?`, `province_id`, `district_id`, `phone?`, `opening_hours?` (ຂໍ້ຄວາມ), `map_url?` (https). ⚓ `warehouse_id` ເພີ່ມໃນ P2-05.
＋ `carriers`: `code`, `name` (ຊື່ບໍລິສັດ ຂຽນຕາມທີ່ເປັນ), `phone?`, `website_url?` (https), `tracking_url_template?` (https, ຕ້ອງມີ `{tracking}`), `fee_collected_at_branch` (ລູກຄ້າຈ່າຍຄ່າຝາກທີ່ສາຂາເອງ).
＋ `shipping_settings` (ແຖວດຽວ, id = 1, ສ້າງໂດຍ migration): `max_standard_weight_grams?` (ໜັກກວ່າ → ສອບຖາມ), `pickup_enabled`.

ການຄິດທາງເລືອກ (`server/src/shipping/options.ts`, pure function):
1. ຫາເຂດ: ເມືອງກ່ອນ → ແຂວງ → ບໍ່ມີເຂດ.
2. **ສິນຄ້າໜັກ/ໃຫຍ່ (D-18):** ມີສິນຄ້າ `shipping_quote_required` (P2-02) ຫຼື ນ້ຳໜັກເກີນ `max_standard_weight_grams` → DELIVERY ແລະ CARRIER_BRANCH ເປັນ "ຕິດຕໍ່ເພື່ອສອບຖາມຄ່າສົ່ງ" ພ້ອມແນະນຳ RFQ. PICKUP ຍັງເລືອກໄດ້.
3. CARRIER_BRANCH: ຄ່າສົ່ງຂອງບໍລິສັດນັ້ນກ່ອນ → ຄ່າສົ່ງທົ່ວໄປຂອງເຂດ → "ຕິດຕໍ່". ຖ້າ `fee_collected_at_branch` ແລະ ບໍ່ມີຄ່າສົ່ງຂອງຮ້ານ → ຮ້ານບໍ່ເກັບ (free).
4. ນ້ຳໜັກບໍ່ຮູ້ (ມີສິນຄ້າບໍ່ມີນ້ຳໜັກ): ໃຊ້ໄດ້ສະເພາະ rate ທີ່ບໍ່ກຳນົດນ້ຳໜັກ (0 → ບໍ່ຈຳກັດ).
5. ເຂດຫ່າງໄກ: ສ້າງເຂດແຍກ (`is_remote`) ແລ້ວໃສ່ເມືອງ. ບໍ່ມີຄ່າເພີ່ມລະດັບບ້ານໃນ MVP.

API: ສາທາລະນະ `GET /api/shipping/options|pickup-points|carriers` (no-store, ສຳລັບສະແດງເທົ່ານັ້ນ); Admin `/api/admin/shipping/*` (permission `shipping.manage` = Super Admin, Admin; audit `shipping.*`). ລາຍລະອຽດ: `server/README.md`.

＋ `shipments` (P3-05): `order_id`, `method` (`DELIVERY` / `PICKUP` / `CARRIER_BRANCH`), `carrier_id?`, `tracking_number?`, `status`
(`PREPARING` / `SHIPPED` / `DELIVERED` / `RETURNED` / `CANCELLED`), `shipped_at`, `delivered_at`, `shipped_by_id`.
- MVP: ໜຶ່ງ order = ໜຶ່ງ shipment (ບໍ່ແຍກສົ່ງ). ⚓ `shipment_lines` ສຳລັບສົ່ງເປັນຫຼາຍຄັ້ງ.
- ຄ່າສົ່ງຄິດໃນ server ຕອນ checkout (P3-03) ຈາກ cart ຂອງ server ແລະ ສຳເນົາເຂົ້າ order. ບໍ່ເຊື່ອຄ່າຈາກ browser.
- ⚓ ເຊື່ອມ API ຂອງບໍລິສັດຂົນສົ່ງ: MVP+.

---|---|
| `zone_id` | |
| `min_weight_grams`, `max_weight_grams?` | ຖ້າຄິດຕາມນ້ຳໜັກ **[D-18]**; ບໍ່ດັ່ງນັ້ນ ແຖວດຽວຕໍ່ເຂດ |
| `min_order_minor?` | ສົ່ງຟຣີ ເມື່ອຍອດເຖິງ (ທາງເລືອກ) |
| `fee_minor`, `currency` | |
| `valid_from`, `valid_to`, `active` | |

＋ `pickup_points`: `code`, `name_lo`, `name_en`, `address`, `province_id`, `district_id`, `phone`, `opening_hours`, `warehouse_id?`, `active`.
＋ `carriers`: `name`, `tracking_url_template` (ເຊັ່ນ `https://…/{tracking}`), `active`.
＋ `shipments`: `order_id`, `method` (`DELIVERY` / `PICKUP`), `carrier_id?`, `tracking_number?`, `status`
(`PREPARING` / `SHIPPED` / `DELIVERED` / `RETURNED` / `CANCELLED`), `shipped_at`, `delivered_at`, `shipped_by_id`.
- MVP: ໜຶ່ງ order = ໜຶ່ງ shipment (ບໍ່ແຍກສົ່ງ). ⚓ `shipment_lines` ສຳລັບສົ່ງເປັນຫຼາຍຄັ້ງ.
- ຄ່າສົ່ງຄິດໃນ server ຕອນ checkout ແລະ ສຳເນົາເຂົ້າ order.

---

## 12. ໃບເກັບເງິນ (invoice)

＋ `invoice_sequences`: `prefix` (ເຊັ່ນ `INV`), `year`, `next_number`. PK (`prefix`, `year`).
- ອອກເລກດ້ວຍ `SELECT … FOR UPDATE` ໃນ transaction ດຽວກັບການສ້າງໃບເກັບເງິນ → **ບໍ່ມີເລກຂ້າມ** (ບໍ່ໃຊ້ PostgreSQL sequence ເພາະມັນຂ້າມເລກໄດ້ເມື່ອ rollback).
- ຮູບແບບເລກ `INV-YYYY-000001`, ເລີ່ມໃໝ່ທຸກປີ — **ຄ່າຊົ່ວຄາວ, ລໍນັກບັນຊີຢືນຢັນ ພາຍໃນ 15 ມ.ກ** **[D-05]**. ຮູບແບບເກັບໃນ `invoice_sequences.prefix` ເພື່ອປ່ຽນໄດ້ໂດຍບໍ່ແກ້ໂຄ້ດ.

＋ `invoices`

| Column | ໝາຍເຫດ |
|---|---|
| `number` | unique |
| `order_id` | unique ໃນ MVP (ໜຶ່ງ order = ໜຶ່ງໃບເກັບເງິນ) |
| `type` | `INVOICE` ; ⚓ `CREDIT_NOTE` (`original_invoice_id`) |
| `status` | `ISSUED` / `VOID` (ໂມຄະ ຕ້ອງມີເຫດຜົນ + ສິດ Accountant/Admin; ເລກບໍ່ນຳມາໃຊ້ຄືນ) |
| `issue_date`, `due_date?` | `due_date` ⚓ ສຳລັບ credit terms |
| ຜູ້ຂາຍ snapshot: `seller_name`, `seller_tax_id`, `seller_address` + `seller_snapshot` (jsonb: tagline, email, ເບີໂທ, ຜູ້ເຊັນ + ຕຳແໜ່ງ, `logo_file_key`), `company_profile_version` | ສຳເນົາຈາກ `company_profile` ຕອນອອກ (5.1). ບໍ່ມີ `tax_id` → ອອກໃບເກັບເງິນ VAT ບໍ່ໄດ້ **[D-26]** |
| ຜູ້ຊື້ snapshot: `buyer_name`, `buyer_tax_id`, `buyer_address` | |
| `currency`, `subtotal_minor`, `discount_minor`, `shipping_fee_minor`, `vat_rate_bp`, `vat_minor`, `total_minor` | |
| `prices_include_vat` | |
| `fx_rate_micro`, `total_lak_minor`, `vat_lak_minor` | ຈຳເປັນ ເມື່ອໃບເກັບເງິນບໍ່ແມ່ນ LAK (CHECK); ສຳເນົາຈາກ order. ເມື່ອເປັນ LAK: `fx_rate_micro` = null, `total_lak_minor` = `total_minor` **[D-02]** |
| `pdf_file_key`, `issued_by_id`, `voided_by_id`, `void_reason`, `voided_at` | |

＋ `invoice_lines`: ສຳເນົາຈາກ `order_lines` (snapshot ຄົບ).

- ຫຼັງ `ISSUED`: trigger ປະຕິເສດການແກ້ທຸກ column, ຍົກເວັ້ນ:
  - `status → VOID` ພ້ອມ column ໂມຄະ (`voided_by_id`, `void_reason`, `voided_at`);
  - `pdf_file_key` ຕັ້ງໄດ້ **ຄັ້ງດຽວ** ຈາກ null → ຄ່າ (PDF ສ້າງຫຼັງອອກໃບເກັບເງິນ). ປ່ຽນ ຫຼື ລຶບຄ່າທີ່ມີແລ້ວ → ປະຕິເສດ.
- DELETE ແລະ TRUNCATE ປະຕິເສດສະເໝີ.
- ເວລາອອກໃບເກັບເງິນ **[D-25]**: ແນະນຳ ເມື່ອການຊຳລະຖືກຢືນຢັນ (ໂອນ/QR) ຫຼື ເມື່ອເກັບເງິນ COD.

---

## 13. Audit log

✔ ມີແລ້ວ: `audit_events` (append-only, trigger ປະຕິເສດ UPDATE/DELETE/TRUNCATE).

- ໃຊ້ table ດຽວນີ້ສຳລັບທຸກໂມດູນ. ເພີ່ມ:
  - ✔ P1-04: `actor_type` ໃຊ້ enum ໃໝ່ `AuditActorType` (STAFF, CUSTOMER, SYSTEM). `SubjectType` ຄືເກົ່າ (token/session ບໍ່ມີ SYSTEM). SYSTEM ບໍ່ມີ `actor_id` (CHECK). `actor_type = null` = ບໍ່ຮູ້ຕົວຕົນ (ເຊັ່ນ ລະຫັດຜ່ານຜິດ).
  - ✔ P1-04: `entity_type TEXT` + `entity_id uuid` ສຳລັບເອກະສານ (order, payment, …), ມີທັງສອງ ຫຼື ບໍ່ມີທັງສອງ (CHECK), index (`entity_type`, `entity_id`, `at`).
  - ✔ P1-04: `actor_role` (StaffRole) = role ຂອງພະນັກງານຕອນເກີດເຫດການ; `recordAudit()` ເຕີມໃຫ້ເອງ. ແຖວເກົ່າບໍ່ມີ → ຜູ້ອ່ານໃຊ້ role ປັດຈຸບັນ.
  - ✔ P1-04: index (`actor_id`, `at`) ແລະ (`type`, `at`) ສຳລັບຕົວກອງ.
- ປະເພດ event ໃໝ່ (ຕົວຢ່າງ): `price.changed`, `price_import.submitted/approved/rejected`, `stock.adjustment.requested/approved/rejected/posted`,
  `stock.transfer`, `order.created/confirmed/cancelled/status_changed`, `payment.slip_uploaded/verified/rejected`, `payment.cod_collected`,
  `shipment.shipped/delivered`, `quotation.created/sent/approved/accepted`, `invoice.issued/voided`, `company.price_group_changed`, `approval.decided`,
  `fx_rate.set`, `discount_threshold.changed`, `company_profile.changed`, `quotation.revised`, `quotation.exported`.
- `details` ບໍ່ມີຂໍ້ມູນລັບ: ບໍ່ມີລະຫັດຜ່ານ, token, ເລກບັນຊີເຕັມ, ຮູບສະລິບ.
- ໝວດ: ເງິນ, ລາຄາ, ສິດ ແລະ ການອະນຸມັດ = `SECURITY`; ຂັ້ນຕອນ order/shipment = `OPERATIONAL`.
- ACCOUNTANT (P1-01) ອ່ານ event ທີ່ type ຂຶ້ນຕົ້ນດ້ວຍ `payment.`, `invoice.`, `fx_rate.` ໄດ້ ທຸກໝວດ (`ACCOUNTANT_AUDIT_TYPE_PREFIXES` ໃນ `server/src/auth/roles.ts`).
- P1-04 (ທາງເລືອກ 2, ຕັດສິນ 21 Dec 2026): ຄົນທີ່ບໍ່ແມ່ນ Super Admin ບໍ່ເຫັນເຫດການທີ່ Super Admin/Admin ເຮັດ ຫຼື ເປັນເປົ້າໝາຍ, **ຍົກເວັ້ນເຫດການເງິນ** (`payment.`, `invoice.`, `fx_rate.`): Admin ແລະ Accountant ເຫັນ, ແຕ່ຜູ້ເຮັດສະແດງເປັນ role ເທົ່ານັ້ນ (ບໍ່ມີ id/ຊື່). ສົ່ງອອກ CSV: Super Admin ເທົ່ານັ້ນ, ຕ້ອງ step-up, ການສົ່ງອອກຖືກບັນທຶກ (`audit_exported`).

---

## 14. Hook ເທົ່ານັ້ນ (ບໍ່ສ້າງໃນ MVP)

| ຫົວຂໍ້ | ສິ່ງທີ່ໃສ່ໄວ້ລ່ວງໜ້າ | ສິ່ງທີ່ບໍ່ເຮັດ |
|---|---|---|
| Credit terms | `companies.credit_limit_minor`, `credit_currency`, `payment_terms_days`; `invoices.due_date`; `approval_type = CREDIT_LIMIT`. `quotations.payment_terms_text` (ເຊັ່ນ "Credit 30 days") ເປັນຂໍ້ຄວາມເທົ່ານັ້ນ | ບໍ່ມີໜ້າຈໍ, ບໍ່ກວດວົງເງິນ, ບໍ່ມີລາຍງານໜີ້ |
| Purchase orders | `stock_movement_reason = PURCHASE_RECEIPT`; `ref_type = PURCHASE_RECEIPT`; `stock_movements.unit_cost_minor` | ບໍ່ມີ `suppliers`, `purchase_orders`, `goods_receipts` (MVP+) |
| Cross-border | ທີ່ຢູ່ມີ `country_code CHAR(2)` ຄ່າເລີ່ມ `LA`. (ຫຼາຍສະກຸນເງິນ ແລະ ອັດຕາແລກປ່ຽນ **ບໍ່ແມ່ນ hook ແລ້ວ** — ສ້າງແທ້ໃນ MVP, ເບິ່ງ 3.3) | ບໍ່ມີ incoterm ແບບມີໂຄງສ້າງ (`delivery_terms_text` ເປັນຂໍ້ຄວາມເທົ່ານັ້ນ), ພາສີ, ເອກະສານສົ່ງອອກ |

---

## 15. ແຜນວາດ ER (Mermaid)

ແບ່ງເປັນ 5 ຮູບ ເພື່ອໃຫ້ອ່ານງ່າຍ. Column `created_at` / `updated_at` / `created_by_*` ມີທຸກ table ແຕ່ບໍ່ໄດ້ສະແດງ.

### 15.1 ພາບລວມ

```mermaid
erDiagram
    COMPANIES ||--o{ CUSTOMERS : employs
    PRICE_GROUPS ||--o{ COMPANIES : "priced by"
    CUSTOMERS ||--o{ RFQS : submits
    RFQS ||--o{ QUOTATIONS : "answered by"
    QUOTATIONS |o--o| ORDERS : "converted to"
    CUSTOMERS ||--o{ ORDERS : places
    ORDERS ||--o{ PAYMENTS : "paid by"
    ORDERS ||--o| SHIPMENTS : "fulfilled by"
    ORDERS ||--o| INVOICES : "billed by"
    ORDERS ||--o{ STOCK_RESERVATIONS : reserves
    PRODUCT_VARIANTS ||--o{ STOCK_MOVEMENTS : moves
    WAREHOUSES ||--o{ STOCK_MOVEMENTS : holds
    APPROVAL_REQUESTS ||--o| STOCK_ADJUSTMENTS : approves
    APPROVAL_REQUESTS ||--o| QUOTATIONS : approves
```

### 15.2 ສິນຄ້າ ແລະ ລາຄາ

```mermaid
erDiagram
    BRANDS ||--o{ PRODUCTS : brands
    CATEGORIES ||--o{ PRODUCTS : groups
    CATEGORIES ||--o{ CATEGORIES : parent
    UNITS_OF_MEASURE ||--o{ PRODUCTS : "sold in"
    PRODUCTS ||--|{ PRODUCT_VARIANTS : has
    PRODUCTS ||--o{ PRODUCT_IMAGES : shows
    PRODUCT_VARIANTS ||--o{ PRODUCT_IMAGES : shows
    PRICE_GROUPS ||--o{ PRICE_GROUP_PRICES : lists
    PRODUCT_VARIANTS ||--o{ PRICE_GROUP_PRICES : "priced in"

    PRODUCTS {
        uuid id PK
        string sku UK
        string name
        string name_lo
        string name_th
        uuid unit_id FK
        bigint price_minor
        char currency
        string vat_category
    }
    PRODUCT_VARIANTS {
        uuid id PK
        uuid product_id FK
        string sku UK
        json option_values
        bigint price_minor "null = product price"
        bigint cost_minor "D-10"
        int weight_grams "D-18"
    }
    PRICE_GROUPS {
        uuid id PK
        string code UK
        char currency
        boolean is_default
    }
    PRICE_GROUP_PRICES {
        uuid id PK
        uuid price_group_id FK
        uuid variant_id FK
        bigint min_qty_minor
        bigint price_minor
        char currency
        timestamptz valid_from
        timestamptz valid_to
    }
    UNITS_OF_MEASURE {
        uuid id PK
        string code UK
        int decimals
    }
```

### 15.3 ລູກຄ້າ, ບໍລິສັດ ແລະ ຂໍ້ມູນຫຼັກ

```mermaid
erDiagram
    TEAMS ||--o{ CUSTOMERS : scopes
    TEAMS ||--o{ COMPANIES : scopes
    STAFF_USERS ||--o{ COMPANIES : "assigned to"
    COMPANIES ||--o{ CUSTOMERS : employs
    PRICE_GROUPS ||--o{ COMPANIES : "priced by"
    CUSTOMERS ||--o{ CUSTOMER_ADDRESSES : owns
    COMPANIES ||--o{ CUSTOMER_ADDRESSES : owns
    PROVINCES ||--|{ DISTRICTS : contains
    DISTRICTS ||--|{ VILLAGES : contains
    PROVINCES ||--o{ CUSTOMER_ADDRESSES : locates
    DISTRICTS ||--o{ CUSTOMER_ADDRESSES : locates
    VILLAGES ||--o{ CUSTOMER_ADDRESSES : locates

    COMPANIES {
        uuid id PK
        string legal_name
        string tax_id UK
        uuid price_group_id FK
        uuid team_id FK
        string status
        bigint credit_limit_minor "hook"
        int payment_terms_days "hook"
    }
    CUSTOMERS {
        uuid id PK
        string email UK
        uuid company_id FK "new"
        string company_name "legacy text"
        string status
    }
    CUSTOMER_ADDRESSES {
        uuid id PK
        uuid customer_id FK
        uuid company_id FK
        uuid province_id FK
        uuid district_id FK
        uuid village_id FK
        string address_line
        boolean is_default
    }
```

### 15.4 ການຂາຍ: RFQ → ໃບສະເໜີລາຄາ → order → ຊຳລະ / ສົ່ງ / ໃບເກັບເງິນ

```mermaid
erDiagram
    CUSTOMERS ||--o{ CARTS : owns
    CARTS ||--o{ CART_ITEMS : contains
    RFQS ||--o{ RFQ_LINES : lists
    RFQS ||--o{ QUOTATIONS : "answered by"
    QUOTATIONS ||--|{ QUOTATION_LINES : lists
    QUOTATIONS |o--o| ORDERS : "converted to"
    ORDERS ||--|{ ORDER_LINES : lists
    ORDERS ||--o{ ORDER_STATUS_HISTORY : logs
    ORDERS ||--o{ PAYMENTS : "paid by"
    PAYMENTS ||--o{ PAYMENT_ATTACHMENTS : "proved by"
    BANK_ACCOUNTS ||--o{ PAYMENTS : receives
    ORDERS ||--o| SHIPMENTS : "fulfilled by"
    CARRIERS ||--o{ SHIPMENTS : carries
    PICKUP_POINTS ||--o{ ORDERS : "picked up at"
    SHIPPING_ZONES ||--o{ SHIPPING_ZONE_AREAS : covers
    SHIPPING_ZONES ||--o{ SHIPPING_RATES : prices
    SHIPPING_RATES ||--o{ ORDERS : "fee from"
    ORDERS ||--o| INVOICES : "billed by"
    INVOICES ||--|{ INVOICE_LINES : lists
    INVOICE_SEQUENCES ||--o{ INVOICES : numbers
    QUOTATION_SEQUENCES ||--o{ QUOTATIONS : numbers
    DISCOUNT_APPROVAL_THRESHOLDS ||--o{ QUOTATIONS : "limits discount"
    EXCHANGE_RATES ||--o{ ORDERS : "converts at"
    COMPANY_PROFILE ||--o{ QUOTATIONS : "snapshot into"
    COMPANY_PROFILE ||--o{ INVOICES : "snapshot into"
    QUOTATIONS |o--o{ QUOTATIONS : "revised as"

    COMPANY_PROFILE {
        uuid id PK
        boolean singleton UK "one row"
        string legal_name_en
        string email "default info@nblao.com"
        string tax_id
        string signatory_name
        string logo_file_key
        int version
    }

    EXCHANGE_RATES {
        uuid id PK
        date rate_date
        char base_currency "always LAK"
        char quote_currency "THB USD"
        bigint rate_micro
    }
    ORDERS {
        uuid id PK
        string number UK
        uuid customer_id FK
        uuid company_id FK
        uuid quotation_id FK
        string status
        string payment_status
        char currency "LAK THB USD"
        bigint subtotal_minor
        bigint shipping_fee_minor
        int vat_rate_bp
        bigint vat_minor
        bigint total_minor
        uuid fx_rate_id FK
        bigint fx_rate_micro
        bigint total_lak_minor
        string idempotency_key
    }
    ORDER_LINES {
        uuid id PK
        uuid order_id FK
        uuid variant_id FK
        string sku "snapshot"
        string name "snapshot"
        bigint qty_minor
        bigint unit_price_minor "snapshot"
        bigint line_total_minor
        char source_currency
        bigint source_unit_price_minor
    }
    PAYMENTS {
        uuid id PK
        uuid order_id FK
        string method "TRANSFER QR COD"
        string status
        bigint amount_minor
        char currency "COD only LAK"
        uuid verified_by_id FK
    }
    INVOICES {
        uuid id PK
        string number UK
        uuid order_id FK
        string status "ISSUED VOID"
        string buyer_tax_id "snapshot"
        string seller_tax_id "snapshot"
        jsonb seller_snapshot
        char currency
        int vat_rate_bp
        bigint total_minor
        bigint fx_rate_micro "required if not LAK"
        bigint total_lak_minor
        string pdf_file_key "set once"
    }
    QUOTATIONS {
        uuid id PK
        string number "NBL-Q-YYMM-NNN"
        int revision
        uuid previous_revision_id FK
        jsonb seller_snapshot
        string status
        char currency
        date valid_until "default +60 days"
        boolean prices_include_vat "default false"
        string payment_terms_text
        string delivery_terms_text
        bigint total_minor
        uuid approval_request_id FK
    }
    DISCOUNT_APPROVAL_THRESHOLDS {
        uuid id PK
        string role UK
        int max_discount_bp
    }
```

### 15.5 ສະຕັອກ ແລະ ການອະນຸມັດ

```mermaid
erDiagram
    WAREHOUSES ||--o{ STOCK_MOVEMENTS : holds
    PRODUCT_VARIANTS ||--o{ STOCK_MOVEMENTS : moves
    WAREHOUSES ||--o{ STOCK_BALANCES : caches
    PRODUCT_VARIANTS ||--o{ STOCK_BALANCES : caches
    ORDER_LINES ||--o{ STOCK_RESERVATIONS : reserves
    STOCK_ADJUSTMENTS ||--|{ STOCK_ADJUSTMENT_LINES : lists
    STOCK_ADJUSTMENTS ||--o{ STOCK_MOVEMENTS : "posts"
    APPROVAL_REQUESTS ||--o| STOCK_ADJUSTMENTS : approves
    STAFF_USERS ||--o{ APPROVAL_REQUESTS : requests
    STAFF_USERS ||--o{ APPROVAL_REQUESTS : decides

    STOCK_MOVEMENTS {
        uuid id PK
        uuid warehouse_id FK
        uuid variant_id FK
        bigint qty_delta_minor "signed"
        string reason
        string ref_type
        uuid ref_id
        bigint balance_after_minor
    }
    STOCK_BALANCES {
        uuid warehouse_id PK
        uuid variant_id PK
        bigint on_hand_minor
        bigint reserved_minor
    }
    STOCK_RESERVATIONS {
        uuid id PK
        uuid order_line_id FK
        bigint qty_minor
        string status
        timestamptz expires_at
    }
    STOCK_ADJUSTMENTS {
        uuid id PK
        string number UK
        string status
        bigint value_lak_minor
        uuid approval_request_id FK
    }
    APPROVAL_REQUESTS {
        uuid id PK
        string type
        string subject_type
        uuid subject_id
        string status
        uuid requested_by_id FK
        uuid decided_by_id FK "must differ"
        jsonb payload
    }
```

---

## 16. ວຽກໃດສ້າງ table ໃດ (migration ຕາມວຽກ)

| ວຽກ | Table / ການປ່ຽນ |
|---|---|
| P1-01 | enum `StaffRole` + `ACCOUNTANT`; permission ໃໝ່ `payments.view`, `invoices.view`, `invoices.export`; MANAGER ບໍ່ມີ `payments.verify` ອີກ (ຢືນຢັນການຊຳລະ = ACCOUNTANT/ADMIN/SUPER_ADMIN) |
| P1-04 | `audit_events`: `entity_type`, `entity_id`, `actor_role`, enum `AuditActorType` (+ SYSTEM), index ຕົວກອງ ✔ |
| P1-05 | `provinces`, `districts`, `villages`, `units_of_measure` (+ seed) ✔ |
| P1-06 | enum `FulfilmentMethod`, `shipping_zones`, `shipping_zone_areas`, `shipping_rates`, `pickup_points`, `carriers`, `shipping_settings` (+ ແຖວດຽວ); permission `shipping.manage` ✔ |
| P2-01 | `categories`: `created_by_*`, ການເຊື່ອງ (`active`) |
| P2-02 | `products` / `product_variants`: ຊື່ lo/th, `unit_id`, `weight_grams`, `shipping_quote_required`, `cost_minor`, default variant, `created_by_*` |
| P2-04 | `approval_requests`, `price_groups`, `price_group_prices` (ໃຊ້ໃນການ import ລາຄາ), `exchange_rates` (+ ໜ້າປ້ອນອັດຕາສຳລັບ Accountant) |
| P2-05 | `warehouses`, `stock_movements`, `stock_balances`, `stock_adjustments`, `stock_adjustment_lines` (+ trigger) |
| P3-01 | `companies`, `customers.company_id`, `customer_addresses` |
| P3-02 | `carts`, `cart_items` |
| P3-03 | `orders`, `order_lines`, `order_status_history`, `stock_reservations` |
| P3-04 | `payments`, `payment_attachments`, `bank_accounts` |
| P3-05 | `shipments` |
| P3-06 | `company_profile` (+ seed, ໜ້າຕັ້ງຄ່າ), `rfqs`, `rfq_lines`, `quotations`, `quotation_lines` (+ trigger ລັອກຫຼັງ DRAFT), `quotation_sequences`, `discount_approval_thresholds` (+ seed ຄ່າເລີ່ມ); Export .xlsx (ບໍ່ມີ table) |
| P3-07 | `invoice_sequences`, `invoices`, `invoice_lines` (+ trigger) |

ໝາຍເຫດ:
- P2-04 ຕ້ອງການ `approval_requests` ກ່ອນ P2-05, ຈຶ່ງສ້າງໃນ P2-04.
- `exchange_rates` ສ້າງໃນ P2-04 ເພື່ອໃຫ້ມີອັດຕາຈິງຫຼາຍອາທິດ ກ່ອນ checkout (P3-03) ແລະ ໃບສະເໜີລາຄາ (P3-06) ໃຊ້.
- ໜ້າຈໍຕັ້ງ `discount_approval_thresholds` ແມ່ນສ່ວນໜຶ່ງຂອງ P3-06 (ແບບງ່າຍ: ຕາຕະລາງ ໜ້າທີ່ → %).
- `company_profile` ສ້າງໃນ P3-06 (ເອກະສານທຳອິດທີ່ໃຊ້); P3-07 ໃຊ້ຕໍ່. Permission ໃໝ່ `company_profile.edit` ແລະ `quotes.export` ເພີ່ມໃນ P3-06.

---

## 17. ຜົນການຕັດສິນ (9 ທ.ວ 2026)

ຕັດສິນໂດຍນັກພັດທະນາ, ອີງໃສ່ໃບສະເໜີລາຄາມາດຕະຖານ NBL-Q-2611-003. ຂໍ້ທີ່ໝາຍ **⏳ ຄ່າຊົ່ວຄາວ — ລໍຢືນຢັນ** ໃຊ້ຄ່ານີ້ໃນການພັດທະນາໄປກ່ອນ,
ແຕ່ຕ້ອງອອກແບບໃຫ້ປ່ຽນໄດ້ງ່າຍ (ຕັ້ງຄ່າ ຫຼື ຂໍ້ມູນ, ບໍ່ hard-code). ຂໍ້ອື່ນ ✅ = ສຸດທ້າຍ.

### ເງິນ ແລະ ພາສີ
| # | ຄຳຖາມ | ຜົນຕັດສິນ | ສະຖານະ |
|---|---|---|---|
| D-01 | ສະກຸນເງິນຂອງ order / ໃບສະເໜີລາຄາ / ໃບເກັບເງິນ | ເອກະສານໜຶ່ງມີສະກຸນດຽວ; ເລືອກໄດ້ LAK / THB / USD (ລູກຄ້າ ຫຼື ພະນັກງານ). ລາຄາຕົ້ນທາງສະກຸນອື່ນ → server ແປງຕອນ checkout ດ້ວຍອັດຕາຂອງມື້ນັ້ນ, ເກັບ `fx_rate_micro` + ສະກຸນຕົ້ນທາງ ໃນ order ແລະ order_lines. Cart ສະແດງຕາມສະກຸນທີ່ເລືອກ (ຄິດໃໝ່ທຸກຄັ້ງ). | ✅ |
| D-02 | ອັດຕາແລກປ່ຽນ | Table `exchange_rates` (base LAK, ຕໍ່ມື້, `rate_micro`), Accountant ປ້ອນ, ມີ audit. ມື້ນັ້ນບໍ່ມີອັດຕາ → checkout THB/USD ບໍ່ໄດ້ (LAK ໄດ້ສະເໝີ). ໃບເກັບເງິນທີ່ບໍ່ແມ່ນ LAK ເກັບ `fx_rate_micro` + `total_lak_minor` (ບໍ່ແມ່ນ hook). ສ້າງໃນ P2-04. | ✅ |
| D-03 | ລາຄາລວມ VAT ບໍ? ອັດຕາ VAT? ສິນຄ້າຍົກເວັ້ນ? | ຄ່າເລີ່ມ: ລາຄາ **ບໍ່ລວມ** VAT (`prices_include_vat = false`). ອັດຕາ VAT ແລະ ລາຍການສິນຄ້າຍົກເວັ້ນ: ລໍນັກບັນຊີ ພາຍໃນ 15 ມ.ກ 2027. | ⏳ ຄ່າຊົ່ວຄາວ — ລໍຢືນຢັນ |
| D-04 | ປັດເສດ VAT | ຕໍ່ໃບ (ຄິດ VAT ຈາກຍອດລວມ) | ✅ |
| D-05 | ເລກໃບເກັບເງິນ | `INV-YYYY-000001`, ເລີ່ມໃໝ່ທຸກປີ, ຊຸດດຽວ. ລໍນັກບັນຊີ ພາຍໃນ 15 ມ.ກ 2027. | ⏳ ຄ່າຊົ່ວຄາວ — ລໍຢືນຢັນ |
| — | ເລກໃບສະເໜີລາຄາ | `NBL-Q-YYMM-NNN` ຕາມແບບຟອມບໍລິສັດ, ເລີ່ມນັບໃໝ່ທຸກເດືອນ (`quotation_sequences`). | ✅ |

### ກຸ່ມລາຄາ ແລະ ລູກຄ້າ
| # | ຄຳຖາມ | ຜົນຕັດສິນ | ສະຖານະ |
|---|---|---|---|
| D-06 | ກຸ່ມລູກຄ້າ = ກຸ່ມລາຄາ? | ອັນດຽວກັນ (`price_groups`) | ✅ |
| D-07 | ກຸ່ມລາຄາ ຕັ້ງໃຫ້ໃຜ? | ບໍລິສັດ | ✅ |
| D-08 | ໃຜຕັ້ງ/ປ່ຽນກຸ່ມລາຄາຂອງບໍລິສັດ? | Admin+; Manager ຂໍຜ່ານ approval | ✅ |
| D-09 | ລາຄາຂັ້ນໄດ ໃນ MVP? | ບໍ່ມີ (column `min_qty_minor` ມີໄວ້) | ✅ |
| D-16 | ລູກຄ້າທົ່ວໄປ (B2C)? | ຮັບ; ກຸ່ມ default; ຕ້ອງອະນຸມັດກ່ອນ (ຄືກັບ Phase 1E) | ✅ |
| D-17 | ເລກຜູ້ເສຍອາກອນ ຈຳເປັນບໍ? | ທາງເລືອກ, ແຕ່ຈຳເປັນກ່ອນອອກໃບເກັບເງິນ VAT ໃນນາມບໍລິສັດ | ✅ |

### ສະຕັອກ
| # | ຄຳຖາມ | ຜົນຕັດສິນ | ສະຖານະ |
|---|---|---|---|
| D-10 | ເກນ 1,000,000 ກີບ ຄິດຈາກ? | ລາຄາທຶນ ຖ້າທີມຂໍ້ມູນມີ; ບໍ່ດັ່ງນັ້ນ ລາຄາຂາຍ default ໄປກ່ອນ | ✅ |
| D-11 | ຈຳນວນສາງ ຕອນເປີດ | ສາງດຽວ; ຈຸດຮັບເອງ ແຍກ table | ✅ |
| D-12 | ຈອງສະຕັອກເມື່ອໃດ? | ຕອນສ້າງ order; ໂອນ/QR ບໍ່ສົ່ງສະລິບພາຍໃນ 48 ຊມ → ຍົກເລີກອັດຕະໂນມັດ | ✅ |
| D-13 | ສະຕັອກຕິດລົບ / backorder | ບໍ່ອະນຸຍາດ; ສິນຄ້າໝົດ → RFQ ເທົ່ານັ້ນ | ✅ |
| D-20 | ຂາຍເປັນເສດສ່ວນ (ແມັດ, ກິໂລ) | ມີ → `qty_minor` + `decimals` ຂອງຫົວໜ່ວຍ | ✅ |

### ການຂາຍ ແລະ ການຊຳລະ
| # | ຄຳຖາມ | ຜົນຕັດສິນ | ສະຖານະ |
|---|---|---|---|
| D-14 | ອາຍຸໃບສະເໜີລາຄາ | ຄ່າເລີ່ມ 60 ມື້, ແກ້ໄດ້ຕໍ່ໃບ | ✅ |
| D-15 | ເກນສ່ວນຫຼຸດທີ່ຕ້ອງອະນຸມັດ | ຄ່າເລີ່ມ Sales ≤ 5%, Manager ≤ 10%, ສູງກວ່ານັ້ນ Admin — ເກັບໃນ `discount_approval_thresholds` (ຕັ້ງຄ່າໄດ້, ບໍ່ hard-code). ລໍຜູ້ບໍລິຫານຢືນຢັນ. | ⏳ ຄ່າຊົ່ວຄາວ — ລໍຢືນຢັນ |
| D-22 | COD | ຮັບເປັນ LAK ເທົ່ານັ້ນ ໃນ MVP (order THB/USD ເລືອກ COD ບໍ່ໄດ້). ພະນັກງານສົ່ງ/ສາງ ບັນທຶກ `COLLECTED`; Accountant ຢືນຢັນ `VERIFIED`. ລໍຜູ້ບໍລິຫານຢືນຢັນ. | ⏳ ຄ່າຊົ່ວຄາວ — ລໍຢືນຢັນ |
| D-23 | QR | QR ຄົງທີ່ ໃນ MVP. `bank_accounts` ມີ `currency`; ສະແດງສະເພາະບັນຊີ/QR ທີ່ສະກຸນກົງກັບ order. ບໍ່ມີ QR ສຳລັບສະກຸນນັ້ນ → ໂອນ + ອັບໂຫຼດສະລິບ. | ✅ |
| D-24 | ຈ່າຍບາງສ່ວນ (ມັດຈຳ) | ບໍ່ ໃນ MVP (table ຮອງຮັບ) | ✅ |
| D-25 | ອອກໃບເກັບເງິນເມື່ອໃດ? | ຕອນຢືນຢັນການຊຳລະ; COD ຕອນເກັບເງິນ. `pdf_file_key` ຕັ້ງໄດ້ຄັ້ງດຽວຫຼັງ `ISSUED`. | ✅ |
| — | ເງື່ອນໄຂໃນໃບສະເໜີລາຄາ | `payment_terms_text`, `delivery_terms_text`, `scope_text`, `inclusions_text`, `exclusions_text` ເປັນຂໍ້ຄວາມເທົ່ານັ້ນ; ບໍ່ມີລະບົບ credit ໃນ MVP. | ✅ |

### ເອກະສານ (ເພີ່ມ 11 ທ.ວ 2026, ຫຼັງ P0-05)
| # | ຄຳຖາມ | ຜົນຕັດສິນ | ສະຖານະ |
|---|---|---|---|
| D-26 | ຂໍ້ມູນບໍລິສັດຜູ້ຂາຍ ໃນເອກະສານ | Table `company_profile` (ແຖວດຽວ): ຊື່, tagline, email, ເບີໂທ, ທີ່ຢູ່, ເລກຜູ້ເສຍອາກອນ, ຜູ້ເຊັນ + ຕຳແໜ່ງ, ໂລໂກ້. Admin ແກ້ໃນໜ້າຕັ້ງຄ່າ, ມີ audit. ໃບສະເໜີລາຄາ / ໃບເກັບເງິນ snapshot ຕອນສ້າງ. Email ເລີ່ມຕົ້ນ `info@nblao.com`. | ✅ |
| D-27 | ການແກ້ໃບສະເໜີລາຄາ | ແກ້ໄດ້ໃນລະບົບຕອນ `DRAFT`; ຫຼັງ `SENT` ແກ້ = revision ໃໝ່ (ເລກດຽວກັນ). | ✅ |
| D-28 | Export Excel | P3-06: export .xlsx ຂອງໃບສະເໜີລາຄາ (ອ່ານຢ່າງດຽວ). | ✅ |
| D-29 | Import ລາຍການຈາກ Excel ເຂົ້າຮ່າງ | MVP+ (ບໍ່ສ້າງກ່ອນເປີດ). | ✅ |

### ສິນຄ້າ ແລະ ການຂົນສົ່ງ
| # | ຄຳຖາມ | ຜົນຕັດສິນ | ສະຖານະ |
|---|---|---|---|
| D-18 | ຄ່າສົ່ງ | ຕາມເຂດຢ່າງດຽວ ໃນ MVP (ສິນຄ້າໃຫຍ່ → RFQ); column ນ້ຳໜັກມີໄວ້ | ✅ |
| D-19 | default variant | ທຸກສິນຄ້າມີ variant ຢ່າງໜ້ອຍໜຶ່ງ | ✅ |
| D-21 | ລາຍຊື່ ແຂວງ/ເມືອງ/ບ້ານ | ຂໍຈາກທີມ ຫຼື ແຫຼ່ງທາງການ; ບ້ານຍັງບໍ່ພ້ອມ → ເປີດດ້ວຍ ແຂວງ/ເມືອງ ແລະ ບ້ານເປັນຂໍ້ຄວາມ | ✅ |

### ສິ່ງທີ່ຍັງຄ້າງ (ກຳນົດ)
- **D-03, D-05:** ນັກບັນຊີຢືນຢັນ ອັດຕາ VAT, ສິນຄ້າຍົກເວັ້ນ ແລະ ຮູບແບບເລກໃບເກັບເງິນ — ພາຍໃນ **15 ມ.ກ 2027** (ກ່ອນ P3-07).
- **D-15, D-22:** ຜູ້ບໍລິຫານຢືນຢັນ ເກນສ່ວນຫຼຸດ ແລະ ກົດ COD — ກ່ອນ P3-04 / P3-06 (ເລີ່ມ ກ.ພ 2027).
