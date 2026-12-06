CREATE TABLE "auth_otp_challenges" (
  "id" text PRIMARY KEY NOT NULL,
  "email" text NOT NULL,
  "purpose" text NOT NULL,
  "code_hash" text NOT NULL,
  "user_id" text,
  "name" text,
  "password_hash" text,
  "ip" text,
  "attempts" integer DEFAULT 0 NOT NULL,
  "expires_at" timestamp with time zone NOT NULL,
  "consumed_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "auth_otp_challenges_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX "idx_auth_otp_email_purpose_created"
  ON "auth_otp_challenges" ("email", "purpose", "created_at");--> statement-breakpoint
CREATE INDEX "idx_auth_otp_ip_created"
  ON "auth_otp_challenges" ("ip", "created_at");--> statement-breakpoint
CREATE INDEX "idx_auth_otp_expires"
  ON "auth_otp_challenges" ("expires_at");
