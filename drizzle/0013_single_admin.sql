-- Single-ADMIN safeguard: at most one row in users may have role = 'ADMIN'.
-- Created conditionally: only when zero or one ADMIN already exists, so the
-- migration never fails on databases that predate this safeguard (which would
-- need manual reconciliation to a single ADMIN first).

--> statement-breakpoint
DO $$ BEGIN
  IF (SELECT count(*) FROM "users" WHERE role = 'ADMIN') <= 1 THEN
    IF NOT EXISTS (
      SELECT 1 FROM pg_indexes WHERE indexname = 'idx_users_single_admin'
    ) THEN
      CREATE UNIQUE INDEX "idx_users_single_admin" ON "users" (role) WHERE role = 'ADMIN';
    END IF;
  END IF;
END $$;
