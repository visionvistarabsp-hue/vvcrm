CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_leads_search_trgm" ON "leads" USING gin ("name" gin_trgm_ops, "phone" gin_trgm_ops, "whatsapp" gin_trgm_ops, "email" gin_trgm_ops, "lead_no" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_customers_search_trgm" ON "customers" USING gin ("name" gin_trgm_ops, "phone" gin_trgm_ops, "whatsapp" gin_trgm_ops, "email" gin_trgm_ops, "customer_no" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_bookings_search_trgm" ON "bookings" USING gin ("booking_no" gin_trgm_ops, "id" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_documents_search_trgm" ON "documents" USING gin ("file_name" gin_trgm_ops, "title" gin_trgm_ops, "id" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_projects_search_trgm" ON "projects" USING gin ("name" gin_trgm_ops, "code" gin_trgm_ops, "location" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "idx_units_search_trgm" ON "units" USING gin ("unit_no" gin_trgm_ops, "bhk" gin_trgm_ops);
