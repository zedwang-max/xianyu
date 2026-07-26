ALTER TABLE "audit_events"
  DROP CONSTRAINT IF EXISTS "audit_events_workspace_id_fkey";

ALTER TABLE "audit_events"
  ALTER COLUMN "workspace_id" TYPE text USING "workspace_id"::text;

ALTER TABLE "workspaces"
  ALTER COLUMN "id" DROP DEFAULT,
  ALTER COLUMN "id" TYPE text USING "id"::text;

CREATE TABLE "users" (
  "id" text PRIMARY KEY,
  "display_name" text NOT NULL,
  "disabled_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

INSERT INTO "users" ("id", "display_name")
SELECT DISTINCT "owner_user_id", 'Existing workspace owner'
FROM "workspaces"
ON CONFLICT ("id") DO NOTHING;

WITH workspace_ids AS (
  SELECT "workspace_id" FROM "job_runs"
  UNION SELECT "workspace_id" FROM "platform_actions"
  UNION SELECT "workspace_id" FROM "products"
  UNION SELECT "workspace_id" FROM "product_variants"
  UNION SELECT "workspace_id" FROM "import_batches"
  UNION SELECT "workspace_id" FROM "content_rules"
  UNION SELECT "workspace_id" FROM "content_scans"
)
INSERT INTO "users" ("id", "display_name")
SELECT
  'legacy-user:' || encode(digest("workspace_id", 'sha256'), 'hex'),
  'Recovered local owner'
FROM workspace_ids
WHERE "workspace_id" IS NOT NULL
ON CONFLICT ("id") DO NOTHING;

WITH workspace_ids AS (
  SELECT "workspace_id" FROM "job_runs"
  UNION SELECT "workspace_id" FROM "platform_actions"
  UNION SELECT "workspace_id" FROM "products"
  UNION SELECT "workspace_id" FROM "product_variants"
  UNION SELECT "workspace_id" FROM "import_batches"
  UNION SELECT "workspace_id" FROM "content_rules"
  UNION SELECT "workspace_id" FROM "content_scans"
)
INSERT INTO "workspaces" ("id", "name", "owner_user_id")
SELECT
  "workspace_id",
  'Recovered workspace ' || left(encode(digest("workspace_id", 'sha256'), 'hex'), 8),
  'legacy-user:' || encode(digest("workspace_id", 'sha256'), 'hex')
FROM workspace_ids
WHERE "workspace_id" IS NOT NULL
ON CONFLICT ("id") DO NOTHING;

ALTER TABLE "workspaces"
  ADD CONSTRAINT "workspaces_owner_user_fk"
  FOREIGN KEY ("owner_user_id") REFERENCES "users"("id");

CREATE TABLE "workspace_memberships" (
  "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "role" text NOT NULL,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "workspace_memberships_pkey" PRIMARY KEY ("workspace_id", "user_id"),
  CONSTRAINT "workspace_memberships_role_check" CHECK ("role" IN ('OWNER', 'ADMIN', 'MEMBER'))
);
CREATE INDEX "workspace_membership_user_idx"
  ON "workspace_memberships" ("user_id", "workspace_id");

INSERT INTO "workspace_memberships" ("workspace_id", "user_id", "role")
SELECT "id", "owner_user_id", 'OWNER'
FROM "workspaces"
ON CONFLICT ("workspace_id", "user_id") DO NOTHING;

CREATE TABLE "auth_sessions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" text NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "token_hash" text NOT NULL,
  "expires_at" timestamptz NOT NULL,
  "revoked_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "auth_session_token_hash_format"
    CHECK ("token_hash" ~ '^[a-f0-9]{64}$')
);
CREATE UNIQUE INDEX "auth_session_token_hash_unique" ON "auth_sessions" ("token_hash");
CREATE INDEX "auth_session_user_expiry_idx" ON "auth_sessions" ("user_id", "expires_at");

ALTER TABLE "job_runs"
  ADD COLUMN "fencing_token" integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT "job_runs_fencing_token_nonnegative" CHECK ("fencing_token" >= 0),
  ADD CONSTRAINT "job_workspace_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id"),
  ADD CONSTRAINT "job_workspace_id_unique" UNIQUE ("workspace_id", "id");

ALTER TABLE "job_checkpoints"
  ADD COLUMN "workspace_id" text;

UPDATE "job_checkpoints" AS checkpoint
SET "workspace_id" = job."workspace_id"
FROM "job_runs" AS job
WHERE checkpoint."job_run_id" = job."id";

ALTER TABLE "job_checkpoints"
  ALTER COLUMN "workspace_id" SET NOT NULL,
  DROP CONSTRAINT IF EXISTS "job_checkpoints_job_run_id_fkey",
  ADD CONSTRAINT "job_checkpoint_workspace_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id"),
  ADD CONSTRAINT "job_checkpoint_workspace_job_fk"
    FOREIGN KEY ("workspace_id", "job_run_id")
    REFERENCES "job_runs"("workspace_id", "id") ON DELETE CASCADE;

ALTER TABLE "platform_actions"
  ADD CONSTRAINT "platform_action_workspace_fk"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id");

ALTER TABLE "products"
  ADD CONSTRAINT "product_workspace_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id"),
  ADD CONSTRAINT "product_workspace_id_unique" UNIQUE ("workspace_id", "id");

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM "product_variants" AS variant
    JOIN "products" AS product ON product."id" = variant."product_id"
    WHERE variant."workspace_id" <> product."workspace_id"
  ) THEN
    RAISE EXCEPTION 'Cross-workspace product variant rows block CODEX-04 migration';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM "import_batches" AS batch
    JOIN "job_runs" AS job ON job."id" = batch."job_run_id"
    WHERE batch."workspace_id" <> job."workspace_id"
  ) THEN
    RAISE EXCEPTION 'Cross-workspace import batch rows block CODEX-04 migration';
  END IF;
END $$;

ALTER TABLE "product_variants"
  DROP CONSTRAINT IF EXISTS "product_variants_product_id_fkey",
  ADD CONSTRAINT "variant_workspace_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id"),
  ADD CONSTRAINT "variant_workspace_product_fk"
    FOREIGN KEY ("workspace_id", "product_id")
    REFERENCES "products"("workspace_id", "id") ON DELETE CASCADE;

ALTER TABLE "import_batches"
  DROP CONSTRAINT IF EXISTS "import_batches_job_run_id_fkey",
  ADD CONSTRAINT "import_batch_workspace_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id"),
  ADD CONSTRAINT "import_batch_workspace_job_fk"
    FOREIGN KEY ("workspace_id", "job_run_id")
    REFERENCES "job_runs"("workspace_id", "id") ON DELETE CASCADE;

ALTER TABLE "content_rules"
  ADD CONSTRAINT "content_rule_workspace_fk"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id");

ALTER TABLE "content_scans"
  ADD CONSTRAINT "content_scan_workspace_fk"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id");

ALTER TABLE "audit_events"
  ADD CONSTRAINT "audit_event_workspace_fk"
  FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id");
