ALTER TABLE "sales_targets"
  ADD COLUMN IF NOT EXISTS "plot_booking_count_target" integer,
  ADD COLUMN IF NOT EXISTS "apartment_booking_count_target" integer;
