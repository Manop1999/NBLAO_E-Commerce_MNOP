-- P1-05: master data (provinces, districts, villages, units of measure).
-- CreateTable
CREATE TABLE "provinces" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_lo" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_th" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "provinces_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "districts" (
    "id" UUID NOT NULL,
    "province_id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_lo" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_th" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "districts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "villages" (
    "id" UUID NOT NULL,
    "district_id" UUID NOT NULL,
    "code" TEXT,
    "name_lo" TEXT NOT NULL,
    "name_en" TEXT,
    "name_th" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "villages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "units_of_measure" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_lo" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_th" TEXT NOT NULL,
    "decimals" SMALLINT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "units_of_measure_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "provinces_code_key" ON "provinces"("code");

-- CreateIndex
CREATE UNIQUE INDEX "districts_code_key" ON "districts"("code");

-- CreateIndex
CREATE INDEX "districts_province_id_sort_order_idx" ON "districts"("province_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "villages_code_key" ON "villages"("code");

-- CreateIndex
CREATE UNIQUE INDEX "villages_district_id_name_lo_key" ON "villages"("district_id", "name_lo");

-- CreateIndex
CREATE UNIQUE INDEX "units_of_measure_code_key" ON "units_of_measure"("code");

-- AddForeignKey
ALTER TABLE "districts" ADD CONSTRAINT "districts_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "villages" ADD CONSTRAINT "villages_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Checks (P1-05). Codes are capital letters and digits only; names are never blank; rows are deactivated, not deleted.
ALTER TABLE "provinces" ADD CONSTRAINT "provinces_code_format" CHECK ("code" ~ '^[A-Z0-9]{1,16}$');
ALTER TABLE "provinces" ADD CONSTRAINT "provinces_names_not_blank" CHECK (btrim("name_lo") <> '' AND btrim("name_en") <> '' AND ("name_th" IS NULL OR btrim("name_th") <> ''));
ALTER TABLE "provinces" ADD CONSTRAINT "provinces_sort_order_non_negative" CHECK ("sort_order" >= 0);

ALTER TABLE "districts" ADD CONSTRAINT "districts_code_format" CHECK ("code" ~ '^[A-Z0-9]{1,16}$');
ALTER TABLE "districts" ADD CONSTRAINT "districts_names_not_blank" CHECK (btrim("name_lo") <> '' AND btrim("name_en") <> '' AND ("name_th" IS NULL OR btrim("name_th") <> ''));
ALTER TABLE "districts" ADD CONSTRAINT "districts_sort_order_non_negative" CHECK ("sort_order" >= 0);

ALTER TABLE "villages" ADD CONSTRAINT "villages_code_format" CHECK ("code" IS NULL OR "code" ~ '^[A-Z0-9]{1,16}$');
ALTER TABLE "villages" ADD CONSTRAINT "villages_names_not_blank" CHECK (btrim("name_lo") <> '' AND ("name_en" IS NULL OR btrim("name_en") <> '') AND ("name_th" IS NULL OR btrim("name_th") <> ''));
ALTER TABLE "villages" ADD CONSTRAINT "villages_sort_order_non_negative" CHECK ("sort_order" >= 0);

ALTER TABLE "units_of_measure" ADD CONSTRAINT "units_of_measure_code_format" CHECK ("code" ~ '^[A-Z0-9]{1,10}$');
ALTER TABLE "units_of_measure" ADD CONSTRAINT "units_of_measure_names_not_blank" CHECK (btrim("name_lo") <> '' AND btrim("name_en") <> '' AND btrim("name_th") <> '');
ALTER TABLE "units_of_measure" ADD CONSTRAINT "units_of_measure_decimals_range" CHECK ("decimals" BETWEEN 0 AND 3);
ALTER TABLE "units_of_measure" ADD CONSTRAINT "units_of_measure_sort_order_non_negative" CHECK ("sort_order" >= 0);

-- Starting units for the nine NB LAO product categories (approved 21 Dec 2026). Lao and Thai names are common words,
-- not official data; Admins can change them later through `pnpm master:import units <file> --apply`.
INSERT INTO "units_of_measure" ("id", "code", "name_lo", "name_en", "name_th", "decimals", "sort_order", "updated_at") VALUES
  (gen_random_uuid(), 'PCS',    'ອັນ',      'Piece',    'ชิ้น',      0, 10,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'UNIT',   'ເຄື່ອງ',    'Unit',     'เครื่อง',   0, 20,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'SET',    'ຊຸດ',      'Set',      'ชุด',       0, 30,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'PAIR',   'ຄູ່',       'Pair',     'คู่',        0, 40,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'BOX',    'ກ່ອງ',     'Box',      'กล่อง',     0, 50,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'PACK',   'ແພັກ',     'Pack',     'แพ็ค',      0, 60,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CARTON', 'ລັງ',      'Carton',   'ลัง',       0, 70,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'ROLL',   'ມ້ວນ',     'Roll',     'ม้วน',      0, 80,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'M',      'ແມັດ',     'Metre',    'เมตร',      2, 90,  CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'LENGTH', 'ເສັ້ນ',     'Length',   'เส้น',      0, 100, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'SHEET',  'ແຜ່ນ',     'Sheet',    'แผ่น',      0, 110, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'REAM',   'ລີມ',      'Ream',     'รีม',       0, 120, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'KG',     'ກິໂລກຣາມ', 'Kilogram', 'กิโลกรัม',  3, 130, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'L',      'ລິດ',      'Litre',    'ลิตร',      3, 140, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'BOTTLE', 'ຂວດ',      'Bottle',   'ขวด',       0, 150, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'CAN',    'ກະປ໋ອງ',    'Can',      'กระป๋อง',   0, 160, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'DRUM',   'ຖັງ',      'Drum',     'ถัง',       0, 170, CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'LOT',    'ລັອດ',     'Lot',      'ล็อต',      0, 180, CURRENT_TIMESTAMP);