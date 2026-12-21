-- P1-06: shipping zones, fees, pickup points, carriers and settings (data model §11, D-18). Additive only.
-- No fee, carrier or pickup point is seeded: Admin enters them. Only the single settings row is created.
-- CreateEnum
CREATE TYPE "FulfilmentMethod" AS ENUM ('DELIVERY', 'PICKUP', 'CARRIER_BRANCH');

-- CreateTable
CREATE TABLE "shipping_zones" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_lo" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_th" TEXT,
    "delivery_enabled" BOOLEAN NOT NULL DEFAULT false,
    "carrier_enabled" BOOLEAN NOT NULL DEFAULT true,
    "is_remote" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "shipping_zones_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipping_zone_areas" (
    "id" UUID NOT NULL,
    "zone_id" UUID NOT NULL,
    "province_id" UUID NOT NULL,
    "district_id" UUID,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shipping_zone_areas_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipping_rates" (
    "id" UUID NOT NULL,
    "zone_id" UUID NOT NULL,
    "method" "FulfilmentMethod" NOT NULL,
    "carrier_id" UUID,
    "min_weight_grams" INTEGER NOT NULL DEFAULT 0,
    "max_weight_grams" INTEGER,
    "fee_minor" BIGINT NOT NULL,
    "currency" CHAR(3) NOT NULL,
    "free_from_minor" BIGINT,
    "valid_from" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "valid_to" TIMESTAMP(3),
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "shipping_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pickup_points" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name_lo" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "name_th" TEXT,
    "address_lo" TEXT NOT NULL,
    "address_en" TEXT,
    "province_id" UUID NOT NULL,
    "district_id" UUID NOT NULL,
    "phone" TEXT,
    "opening_hours" TEXT,
    "map_url" TEXT,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "pickup_points_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "carriers" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "website_url" TEXT,
    "tracking_url_template" TEXT,
    "fee_collected_at_branch" BOOLEAN NOT NULL DEFAULT false,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "carriers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shipping_settings" (
    "id" SMALLINT NOT NULL DEFAULT 1,
    "max_standard_weight_grams" INTEGER,
    "pickup_enabled" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" UUID,

    CONSTRAINT "shipping_settings_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shipping_zones_code_key" ON "shipping_zones"("code");

-- CreateIndex
CREATE UNIQUE INDEX "shipping_zone_areas_district_id_key" ON "shipping_zone_areas"("district_id");

-- CreateIndex
CREATE INDEX "shipping_zone_areas_zone_id_idx" ON "shipping_zone_areas"("zone_id");

-- CreateIndex
-- NULLS NOT DISTINCT: a province can be added as a whole (district_id NULL) to one zone only.
CREATE UNIQUE INDEX "shipping_zone_areas_province_id_district_id_key" ON "shipping_zone_areas"("province_id", "district_id") NULLS NOT DISTINCT;

-- CreateIndex
CREATE INDEX "shipping_rates_zone_id_method_idx" ON "shipping_rates"("zone_id", "method");

-- CreateIndex
CREATE INDEX "shipping_rates_carrier_id_idx" ON "shipping_rates"("carrier_id");

-- CreateIndex
CREATE UNIQUE INDEX "pickup_points_code_key" ON "pickup_points"("code");

-- CreateIndex
CREATE UNIQUE INDEX "carriers_code_key" ON "carriers"("code");

-- AddForeignKey
ALTER TABLE "shipping_zone_areas" ADD CONSTRAINT "shipping_zone_areas_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "shipping_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_zone_areas" ADD CONSTRAINT "shipping_zone_areas_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_zone_areas" ADD CONSTRAINT "shipping_zone_areas_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_zone_id_fkey" FOREIGN KEY ("zone_id") REFERENCES "shipping_zones"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shipping_rates" ADD CONSTRAINT "shipping_rates_carrier_id_fkey" FOREIGN KEY ("carrier_id") REFERENCES "carriers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_points" ADD CONSTRAINT "pickup_points_province_id_fkey" FOREIGN KEY ("province_id") REFERENCES "provinces"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pickup_points" ADD CONSTRAINT "pickup_points_district_id_fkey" FOREIGN KEY ("district_id") REFERENCES "districts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Data integrity checks (hand-written; Prisma does not model CHECK constraints).
ALTER TABLE "shipping_zones"
  ADD CONSTRAINT "shipping_zones_code_format" CHECK ("code" ~ '^[A-Z0-9_-]{1,32}$'),
  ADD CONSTRAINT "shipping_zones_names_not_blank" CHECK (btrim("name_lo") <> '' AND btrim("name_en") <> ''),
  ADD CONSTRAINT "shipping_zones_sort_order_nonnegative" CHECK ("sort_order" >= 0),
  ADD CONSTRAINT "shipping_zones_version_positive" CHECK ("version" >= 1);

ALTER TABLE "shipping_rates"
  ADD CONSTRAINT "shipping_rates_method_has_rate" CHECK ("method" <> 'PICKUP'),
  ADD CONSTRAINT "shipping_rates_delivery_no_carrier" CHECK ("method" <> 'DELIVERY' OR "carrier_id" IS NULL),
  ADD CONSTRAINT "shipping_rates_fee_nonnegative" CHECK ("fee_minor" >= 0),
  ADD CONSTRAINT "shipping_rates_free_from_nonnegative" CHECK ("free_from_minor" IS NULL OR "free_from_minor" >= 0),
  ADD CONSTRAINT "shipping_rates_currency_supported" CHECK ("currency" IN ('LAK', 'THB', 'USD')),
  ADD CONSTRAINT "shipping_rates_weight_band" CHECK ("min_weight_grams" >= 0 AND ("max_weight_grams" IS NULL OR "max_weight_grams" > "min_weight_grams")),
  ADD CONSTRAINT "shipping_rates_valid_period" CHECK ("valid_to" IS NULL OR "valid_to" > "valid_from"),
  ADD CONSTRAINT "shipping_rates_sort_order_nonnegative" CHECK ("sort_order" >= 0),
  ADD CONSTRAINT "shipping_rates_version_positive" CHECK ("version" >= 1);

ALTER TABLE "pickup_points"
  ADD CONSTRAINT "pickup_points_code_format" CHECK ("code" ~ '^[A-Z0-9_-]{1,32}$'),
  ADD CONSTRAINT "pickup_points_names_not_blank" CHECK (btrim("name_lo") <> '' AND btrim("name_en") <> '' AND btrim("address_lo") <> ''),
  ADD CONSTRAINT "pickup_points_map_url_https" CHECK ("map_url" IS NULL OR "map_url" ~ '^https://'),
  ADD CONSTRAINT "pickup_points_sort_order_nonnegative" CHECK ("sort_order" >= 0),
  ADD CONSTRAINT "pickup_points_version_positive" CHECK ("version" >= 1);

ALTER TABLE "carriers"
  ADD CONSTRAINT "carriers_code_format" CHECK ("code" ~ '^[A-Z0-9_-]{1,32}$'),
  ADD CONSTRAINT "carriers_name_not_blank" CHECK (btrim("name") <> ''),
  ADD CONSTRAINT "carriers_website_url_https" CHECK ("website_url" IS NULL OR "website_url" ~ '^https://'),
  ADD CONSTRAINT "carriers_tracking_url_template" CHECK ("tracking_url_template" IS NULL OR ("tracking_url_template" ~ '^https://' AND position('{tracking}' in "tracking_url_template") > 0)),
  ADD CONSTRAINT "carriers_sort_order_nonnegative" CHECK ("sort_order" >= 0),
  ADD CONSTRAINT "carriers_version_positive" CHECK ("version" >= 1);

ALTER TABLE "shipping_settings"
  ADD CONSTRAINT "shipping_settings_single_row" CHECK ("id" = 1),
  ADD CONSTRAINT "shipping_settings_max_weight_positive" CHECK ("max_standard_weight_grams" IS NULL OR "max_standard_weight_grams" > 0),
  ADD CONSTRAINT "shipping_settings_version_positive" CHECK ("version" >= 1);

-- The single settings row: no weight limit yet, pickup on (it shows only once a pickup point exists).
INSERT INTO "shipping_settings" ("id", "max_standard_weight_grams", "pickup_enabled", "version", "updated_at")
VALUES (1, NULL, true, 1, CURRENT_TIMESTAMP);
