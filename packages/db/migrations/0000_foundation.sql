CREATE EXTENSION IF NOT EXISTS "pgcrypto";

DO $$ BEGIN
  CREATE TYPE "workspace_status" AS ENUM ('ACTIVE', 'SUSPENDED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "job_status" AS ENUM ('PENDING', 'RUNNING', 'CANCELLATION_REQUESTED', 'CANCELLED', 'COMPLETED', 'FAILED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "platform_action_status" AS ENUM ('DRAFT', 'VALIDATED', 'AWAITING_APPROVAL', 'APPROVED', 'REJECTED', 'EXECUTING', 'CANCELLATION_REQUESTED', 'CANCELLED', 'SUCCEEDED', 'FAILED', 'UNCERTAIN');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "approval_status" AS ENUM ('PENDING', 'APPROVED', 'REJECTED', 'EXPIRED');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  CREATE TYPE "audit_result" AS ENUM ('SUCCESS', 'DENIED', 'FAILED', 'PENDING');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS "workspaces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" text NOT NULL,
  "owner_user_id" text NOT NULL,
  "status" workspace_status NOT NULL DEFAULT 'ACTIVE',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS "audit_events" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" uuid NOT NULL REFERENCES "workspaces"("id"),
  "actor_id" text NOT NULL,
  "correlation_id" text NOT NULL,
  "action" text NOT NULL,
  "entity_type" text NOT NULL,
  "entity_id" text NOT NULL,
  "payload_hash" text,
  "adapter" text,
  "result" audit_result NOT NULL,
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "audit_workspace_created_idx" ON "audit_events" ("workspace_id", "created_at");
CREATE INDEX IF NOT EXISTS "audit_correlation_idx" ON "audit_events" ("correlation_id");

CREATE TABLE IF NOT EXISTS "job_runs" (
  "id" uuid PRIMARY KEY,
  "workspace_id" text NOT NULL,
  "type" text NOT NULL,
  "status" job_status NOT NULL DEFAULT 'PENDING',
  "total_items" integer NOT NULL,
  "processed_items" integer NOT NULL DEFAULT 0,
  "current_step" text NOT NULL DEFAULT 'INITIALIZE',
  "cancellation_requested_at" timestamptz,
  "lease_owner" text,
  "lease_expires_at" timestamptz,
  "heartbeat_at" timestamptz,
  "error_message" text,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "job_workspace_status_idx" ON "job_runs" ("workspace_id", "status");

CREATE TABLE IF NOT EXISTS "job_checkpoints" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "job_run_id" uuid NOT NULL REFERENCES "job_runs"("id") ON DELETE CASCADE,
  "sequence" integer NOT NULL,
  "step" text NOT NULL,
  "cursor" integer NOT NULL,
  "data" jsonb NOT NULL DEFAULT '{}'::jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "job_checkpoint_sequence_unique" UNIQUE ("job_run_id", "sequence")
);
CREATE INDEX IF NOT EXISTS "job_checkpoint_latest_idx" ON "job_checkpoints" ("job_run_id", "sequence");

CREATE TABLE IF NOT EXISTS "platform_actions" (
  "id" uuid PRIMARY KEY,
  "workspace_id" text NOT NULL,
  "connection_id" text,
  "adapter_id" text NOT NULL DEFAULT 'unavailable',
  "action_type" text NOT NULL,
  "target_external_id" text,
  "capability" text NOT NULL,
  "payload" jsonb NOT NULL,
  "payload_hash" text NOT NULL,
  "idempotency_key" text NOT NULL UNIQUE,
  "business_operation_id" text NOT NULL,
  "status" platform_action_status NOT NULL DEFAULT 'DRAFT',
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS "platform_action_workspace_status_idx" ON "platform_actions" ("workspace_id", "status");

CREATE TABLE IF NOT EXISTS "approval_requests" (
  "id" uuid PRIMARY KEY,
  "action_id" uuid NOT NULL REFERENCES "platform_actions"("id") ON DELETE CASCADE,
  "payload_hash" text NOT NULL,
  "status" approval_status NOT NULL DEFAULT 'PENDING',
  "decided_by" text,
  "decided_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "approval_action_payload_unique" UNIQUE ("action_id", "payload_hash")
);
CREATE INDEX IF NOT EXISTS "approval_action_status_idx" ON "approval_requests" ("action_id", "status");

CREATE TABLE IF NOT EXISTS "worker_heartbeats" (
  "worker_id" text PRIMARY KEY,
  "queue_name" text NOT NULL,
  "healthy" boolean NOT NULL DEFAULT true,
  "heartbeat_at" timestamptz NOT NULL DEFAULT now(),
  "metadata" jsonb NOT NULL DEFAULT '{}'::jsonb
);
