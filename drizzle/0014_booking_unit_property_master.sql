-- Migration: booking unit manual entry + centralized Property Master seed
--
-- 1. Add a free-text `unit_no` column to `bookings` so a unit can be typed
--    manually instead of requiring a row in the `units` inventory table.
--    Existing `unit_id` references are preserved (historical bookings keep
--    working); the new column is nullable and backfilled from the unit
--    relation where one exists.
--
-- 2. Seed the five Property Master entries into the existing `projects`
--    table (the single source of truth for Leads, Meetings and Bookings).
--    Existing projects are NOT renamed or merged. The seed is idempotent
--    via `ON CONFLICT DO NOTHING` on the unique `code` column.

BEGIN;

-- 1. Booking unit manual entry ----------------------------------------------
ALTER TABLE "bookings" ADD COLUMN IF NOT EXISTS "unit_no" text;

-- Backfill from the units relation so old bookings display their unit number.
UPDATE "bookings" b
SET "unit_no" = u."unit_no"
FROM "units" u
WHERE b."unit_id" = u."id" AND b."unit_no" IS NULL;

-- Add a JSONB meta column to payments for idempotency keys (requestKey).
ALTER TABLE "payments" ADD COLUMN IF NOT EXISTS "meta" jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. Property Master seed ----------------------------------------------------
-- The projects table already serves as the central property master:
--   - id() stable UUID
--   - name text
--   - status ('ACTIVE' / 'ON_HOLD' / 'COMPLETED')
--   - createdAt / updatedAt timestamps
--   - unique code constraint
-- Existing rows are preserved; new entries are added only if their code
-- does not already exist.

INSERT INTO "projects" ("id", "code", "name", "location", "city", "state", "status", "price_range_min", "price_range_max", "amenities", "images", "metadata", "created_at", "updated_at")
VALUES
  (gen_random_uuid(), 'PROP-YUVRAJ',   'Yuvraj Park',       'Unspecified', '', '', 'ACTIVE', NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{"source":"property_master"}'::jsonb, now(), now()),
  (gen_random_uuid(), 'PROP-VAIKUNTH', 'Vaikunth Residency','Unspecified', '', '', 'ACTIVE', NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{"source":"property_master"}'::jsonb, now(), now()),
  (gen_random_uuid(), 'PROP-DREAM',    'Dream Residency',   'Unspecified', '', '', 'ACTIVE', NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{"source":"property_master"}'::jsonb, now(), now()),
  (gen_random_uuid(), 'PROP-HEALTH',   'Health Homes',      'Unspecified', '', '', 'ACTIVE', NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{"source":"property_master"}'::jsonb, now(), now()),
  (gen_random_uuid(), 'PROP-ORCADE',   'Orcade Farmhouse',  'Unspecified', '', '', 'ACTIVE', NULL, NULL, '[]'::jsonb, '[]'::jsonb, '{"source":"property_master"}'::jsonb, now(), now())
ON CONFLICT ("code") DO NOTHING;

COMMIT;