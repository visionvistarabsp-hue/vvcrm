-- Migration: unit size/price ranges, project salesperson, Orchid Farmhouse seed
--
-- 1. Add min/max size and price columns to units so a unit can express a range
--    (e.g. "1200–1500 sq ft, ₹45L–₹55L"). Existing area_sqft/price are
--    preserved; the new columns are nullable.
--
-- 2. Add salesperson_id to projects so each property can have an assigned
--    team leader.
--
-- 3. Seed "Orchid Farmhouse" (the user-specified spelling). Migration 0014
--    seeded "Orcade Farmhouse" — a DIFFERENT name. Both are preserved; the
--    user must decide whether they are the same property or distinct.
--    This migration adds Orchid as a new entry with ON CONFLICT DO NOTHING.

BEGIN;

-- 1. Unit size/price ranges --------------------------------------------------
ALTER TABLE "units" ADD COLUMN IF NOT EXISTS "min_size_sqft" numeric(10, 2);
ALTER TABLE "units" ADD COLUMN IF NOT EXISTS "max_size_sqft" numeric(10, 2);
ALTER TABLE "units" ADD COLUMN IF NOT EXISTS "min_price" numeric(14, 2);
ALTER TABLE "units" ADD COLUMN IF NOT EXISTS "max_price" numeric(14, 2);

-- Backfill min/max from existing area_sqft/price where they are set.
UPDATE "units" SET "min_size_sqft" = "area_sqft" WHERE "min_size_sqft" IS NULL AND "area_sqft" IS NOT NULL;
UPDATE "units" SET "max_size_sqft" = "area_sqft" WHERE "max_size_sqft" IS NULL AND "area_sqft" IS NOT NULL;
UPDATE "units" SET "min_price" = "price" WHERE "min_price" IS NULL;
UPDATE "units" SET "max_price" = "price" WHERE "max_price" IS NULL;

-- 2. Project assigned team leader --------------------------------------------
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "salesperson_id" text REFERENCES "users"("id");

-- 3. Seed Orchid Farmhouse (distinct from Orcade Farmhouse) ------------------
INSERT INTO "projects" ("id", "code", "name", "location", "city", "state", "status", "price_range_min", "price_range_max", "amenities", "images", "metadata", "created_at", "updated_at")
VALUES
  (gen_random_uuid(), 'PROP-ORCHID', 'Orchid Farmhouse', 'Unspecified', '', '', 'ACTIVE', NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{"source":"property_master"}'::jsonb, now(), now())
ON CONFLICT ("code") DO NOTHING;

COMMIT;