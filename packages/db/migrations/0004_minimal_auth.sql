ALTER TABLE "users"
  ADD COLUMN "login_name" text,
  ADD COLUMN "password_hash" text,
  ADD CONSTRAINT "users_login_name_format"
    CHECK ("login_name" IS NULL OR "login_name" ~ '^[a-z0-9_.-]{3,64}$'),
  ADD CONSTRAINT "users_password_hash_format"
    CHECK ("password_hash" IS NULL OR "password_hash" ~ '^scrypt\$[A-Za-z0-9_-]+\$[A-Za-z0-9_-]+$');

CREATE UNIQUE INDEX "users_login_name_unique" ON "users" ("login_name");

CREATE TABLE "registration_invites" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "workspace_id" text NOT NULL REFERENCES "workspaces"("id") ON DELETE CASCADE,
  "code_hash" text NOT NULL,
  "role" text NOT NULL DEFAULT 'MEMBER',
  "expires_at" timestamptz NOT NULL,
  "used_at" timestamptz,
  "used_by_user_id" text REFERENCES "users"("id") ON DELETE SET NULL,
  "created_by_user_id" text NOT NULL REFERENCES "users"("id"),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "updated_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "registration_invite_code_hash_format"
    CHECK ("code_hash" ~ '^[a-f0-9]{64}$'),
  CONSTRAINT "registration_invite_role_check"
    CHECK ("role" IN ('ADMIN', 'MEMBER'))
);

CREATE UNIQUE INDEX "registration_invite_code_hash_unique"
  ON "registration_invites" ("code_hash");
CREATE INDEX "registration_invite_workspace_expiry_idx"
  ON "registration_invites" ("workspace_id", "expires_at");
