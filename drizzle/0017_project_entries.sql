-- Migration: project entries table
--
-- Creates a new `project_entries` table for storing per-project customer
-- entries (one row per customer). This is separate from the inventory `units`
-- table, which requires unitNo and price and is not suitable for customer
-- entry records.
BEGIN;

CREATE TABLE IF NOT EXISTS "project_entries" (
  "id" text PRIMARY KEY NOT NULL,
  "project_id" text NOT NULL REFERENCES "projects"("id") ON DELETE cascade,
  "customer_name" text NOT NULL,
  "min_size_sqft" numeric(10, 2),
  "max_size_sqft" numeric(10, 2),
  "min_price" numeric(14, 2),
  "max_price" numeric(14, 2),
  "created_by_id" text REFERENCES "users"("id"),
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);

CREATE INDEX IF NOT EXISTS "idx_project_entries_project" ON "project_entries" ("project_id");
CREATE INDEX IF NOT EXISTS "idx_project_entries_created_by" ON "project_entries" ("created_by_id");

COMMIT;