DO $$ BEGIN
  CREATE TYPE "import_batch_status" AS ENUM ('PENDING', 'RUNNING', 'CANCELLATION_REQUESTED', 'CANCELLED', 'COMPLETED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "products" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" text NOT NULL,
  "source_sku" text NOT NULL,
  "title" text NOT NULL,
  "description" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "product_workspace_sku_unique" UNIQUE ("workspace_id", "source_sku")
);
CREATE INDEX IF NOT EXISTS "product_workspace_idx" ON "products" ("workspace_id");

CREATE TABLE IF NOT EXISTS "product_variants" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" text NOT NULL,
  "product_id" uuid NOT NULL REFERENCES "products"("id") ON DELETE CASCADE,
  "source_sku" text NOT NULL,
  "name" text NOT NULL,
  "price_cents" integer NOT NULL,
  "cost_cents" integer,
  "stock" integer NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "variant_workspace_sku_unique" UNIQUE ("workspace_id", "source_sku")
);
CREATE INDEX IF NOT EXISTS "variant_workspace_product_idx" ON "product_variants" ("workspace_id", "product_id");

CREATE TABLE IF NOT EXISTS "import_batches" (
  "id" uuid PRIMARY KEY,
  "job_run_id" uuid NOT NULL UNIQUE REFERENCES "job_runs"("id") ON DELETE CASCADE,
  "workspace_id" text NOT NULL,
  "filename" text NOT NULL,
  "file_hash" text NOT NULL,
  "source_content" text NOT NULL,
  "status" import_batch_status NOT NULL DEFAULT 'PENDING',
  "total_rows" integer NOT NULL,
  "success_count" integer NOT NULL DEFAULT 0,
  "failure_count" integer NOT NULL DEFAULT 0,
  "error_report_csv" text NOT NULL DEFAULT '"row","field","code","message","value"' || E'\r\n',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "import_batch_workspace_hash_unique" UNIQUE ("workspace_id", "file_hash")
);
CREATE INDEX IF NOT EXISTS "import_batch_workspace_created_idx" ON "import_batches" ("workspace_id", "created_at");
