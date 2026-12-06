-- Migration: project-level size/price range fields
--
-- Adds four nullable columns to the projects table so a project can express
-- its unit size and price range (e.g. "1200–1500 sq ft, ₹45L–₹55L").
-- These are manually entered by a Team Leader via the Projects & Units UI.
-- Existing data is preserved; the columns are nullable and default to NULL.

BEGIN;

ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "min_size_sqft" numeric(10, 2);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "max_size_sqft" numeric(10, 2);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "min_price" numeric(14, 2);
ALTER TABLE "projects" ADD COLUMN IF NOT EXISTS "max_price" numeric(14, 2);

COMMIT;