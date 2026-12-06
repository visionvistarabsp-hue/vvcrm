-- Normalize user roles to the two-role model: ADMIN and TEAM_LEADER.
-- Role mapping:
--   SUPER_ADMIN   -> ADMIN
--   ADMIN         -> ADMIN          (no change, already ADMIN)
--   TEAM_LEADER   -> TEAM_LEADER    (no change, already TEAM_LEADER)
--   TEAM_MEMBER   -> TEAM_LEADER
--   SALES_MANAGER -> TEAM_LEADER
--   SALES_EXECUTIVE -> TEAM_LEADER
--   DOCUMENT_MANAGER -> TEAM_LEADER
--   ACCOUNTS      -> TEAM_LEADER
--   VIEW_ONLY     -> TEAM_LEADER
--
-- Preserves all account IDs, credentials, relationships, and audit history.
-- Does NOT grant ADMIN to anyone who was not already ADMIN or SUPER_ADMIN.

--> statement-breakpoint
UPDATE "users" SET role = 'ADMIN' WHERE role = 'SUPER_ADMIN';

--> statement-breakpoint
UPDATE "users" SET role = 'TEAM_LEADER'
  WHERE role IN ('TEAM_MEMBER', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'DOCUMENT_MANAGER', 'ACCOUNTS', 'VIEW_ONLY');

--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'chk_users_role'
  ) THEN
    ALTER TABLE "users" DROP CONSTRAINT "chk_users_role";
  END IF;
END $$;

--> statement-breakpoint
ALTER TABLE "users"
  ADD CONSTRAINT "chk_users_role" CHECK (role IN ('ADMIN', 'TEAM_LEADER'));
