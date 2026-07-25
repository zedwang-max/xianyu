CREATE TYPE "public"."content_rule_severity" AS ENUM('WARN', 'BLOCK');
--> statement-breakpoint
CREATE TABLE "content_rules" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" text NOT NULL,
  "term" text NOT NULL,
  "normalized_term" text NOT NULL,
  "severity" "content_rule_severity" NOT NULL,
  "category" text NOT NULL,
  "suggestion" text,
  "enabled" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_scans" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" text NOT NULL,
  "content_hash" text NOT NULL,
  "character_count" integer NOT NULL,
  "block_count" integer NOT NULL,
  "warning_count" integer NOT NULL,
  "truncated" boolean DEFAULT false NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "content_rule_workspace_term_unique" ON "content_rules" USING btree ("workspace_id","normalized_term");
--> statement-breakpoint
CREATE INDEX "content_rule_workspace_enabled_idx" ON "content_rules" USING btree ("workspace_id","enabled");
--> statement-breakpoint
CREATE INDEX "content_scan_workspace_created_idx" ON "content_scans" USING btree ("workspace_id","created_at");
--> statement-breakpoint
CREATE INDEX "content_scan_workspace_hash_idx" ON "content_scans" USING btree ("workspace_id","content_hash");
