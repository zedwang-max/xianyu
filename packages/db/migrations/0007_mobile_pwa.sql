CREATE TYPE "mobile_inbox_kind" AS ENUM ('buyer_message', 'sourcing_lead');

CREATE TABLE "mobile_inbox_items" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" text NOT NULL,
  "idempotency_key" uuid NOT NULL,
  "content_text" text NOT NULL,
  "source_app" text,
  "kind" "mobile_inbox_kind" NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "mobile_inbox_items_workspace_id_workspaces_id_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id")
    ON DELETE cascade
);

CREATE UNIQUE INDEX "mobile_inbox_workspace_idempotency_unique"
  ON "mobile_inbox_items" USING btree ("workspace_id", "idempotency_key");
CREATE INDEX "mobile_inbox_workspace_created_idx"
  ON "mobile_inbox_items" USING btree ("workspace_id", "created_at");

CREATE TABLE "web_push_subscriptions" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "workspace_id" text NOT NULL,
  "user_id" text NOT NULL,
  "endpoint" text NOT NULL,
  "p256dh" text NOT NULL,
  "auth" text NOT NULL,
  "expires_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "web_push_subscriptions_workspace_id_workspaces_id_fk"
    FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id")
    ON DELETE cascade,
  CONSTRAINT "web_push_subscriptions_user_id_users_id_fk"
    FOREIGN KEY ("user_id") REFERENCES "public"."users"("id")
    ON DELETE cascade,
  CONSTRAINT "web_push_subscription_membership_fk"
    FOREIGN KEY ("workspace_id", "user_id")
    REFERENCES "public"."workspace_memberships"("workspace_id", "user_id")
    ON DELETE cascade
);

CREATE UNIQUE INDEX "web_push_subscription_workspace_endpoint_unique"
  ON "web_push_subscriptions" USING btree ("workspace_id", "endpoint");
CREATE INDEX "web_push_subscription_workspace_idx"
  ON "web_push_subscriptions" USING btree ("workspace_id", "created_at");
