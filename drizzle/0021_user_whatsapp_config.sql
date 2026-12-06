CREATE TABLE IF NOT EXISTS "user_whatsapp_configs" (
  "user_id" text PRIMARY KEY REFERENCES "users"("id") ON DELETE CASCADE,
  "access_token" text NOT NULL,
  "phone_number_id" text NOT NULL,
  "from_phone" text NOT NULL DEFAULT '',
  "template_name" text NOT NULL DEFAULT 'lead_alert',
  "template_language" text NOT NULL DEFAULT 'en',
  "is_active" boolean NOT NULL DEFAULT true,
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
