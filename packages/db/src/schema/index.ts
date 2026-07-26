import {
  boolean,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const createdAt = timestamp("created_at", { withTimezone: true }).notNull().defaultNow();
const updatedAt = timestamp("updated_at", { withTimezone: true }).notNull().defaultNow();

export const workspaceStatusEnum = pgEnum("workspace_status", ["ACTIVE", "SUSPENDED"]);
export const jobStatusEnum = pgEnum("job_status", [
  "PENDING",
  "RUNNING",
  "CANCELLATION_REQUESTED",
  "CANCELLED",
  "COMPLETED",
  "FAILED",
]);
export const platformActionStatusEnum = pgEnum("platform_action_status", [
  "DRAFT",
  "VALIDATED",
  "AWAITING_APPROVAL",
  "APPROVED",
  "REJECTED",
  "EXECUTING",
  "CANCELLATION_REQUESTED",
  "CANCELLED",
  "SUCCEEDED",
  "FAILED",
  "UNCERTAIN",
]);
export const approvalStatusEnum = pgEnum("approval_status", [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "EXPIRED",
]);
export const auditResultEnum = pgEnum("audit_result", ["SUCCESS", "DENIED", "FAILED", "PENDING"]);
export const importBatchStatusEnum = pgEnum("import_batch_status", [
  "PENDING",
  "RUNNING",
  "CANCELLATION_REQUESTED",
  "CANCELLED",
  "COMPLETED",
  "FAILED",
]);
export const contentRuleSeverityEnum = pgEnum("content_rule_severity", ["WARN", "BLOCK"]);
export const mobileInboxKindEnum = pgEnum("mobile_inbox_kind", ["buyer_message", "sourcing_lead"]);

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    loginName: text("login_name"),
    passwordHash: text("password_hash"),
    displayName: text("display_name").notNull(),
    disabledAt: timestamp("disabled_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [uniqueIndex("users_login_name_unique").on(table.loginName)],
);

export const workspaces = pgTable("workspaces", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  ownerUserId: text("owner_user_id")
    .notNull()
    .references(() => users.id),
  status: workspaceStatusEnum("status").notNull().default("ACTIVE"),
  createdAt,
  updatedAt,
});

export const workspaceMemberships = pgTable(
  "workspace_memberships",
  {
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    createdAt,
  },
  (table) => [
    primaryKey({ columns: [table.workspaceId, table.userId] }),
    index("workspace_membership_user_idx").on(table.userId, table.workspaceId),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    revokedAt: timestamp("revoked_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("auth_session_token_hash_unique").on(table.tokenHash),
    index("auth_session_user_expiry_idx").on(table.userId, table.expiresAt),
  ],
);

export const registrationInvites = pgTable(
  "registration_invites",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    codeHash: text("code_hash").notNull(),
    role: text("role").notNull().default("MEMBER"),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    usedByUserId: text("used_by_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => users.id),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("registration_invite_code_hash_unique").on(table.codeHash),
    index("registration_invite_workspace_expiry_idx").on(table.workspaceId, table.expiresAt),
  ],
);

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    actorId: text("actor_id").notNull(),
    correlationId: text("correlation_id").notNull(),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    payloadHash: text("payload_hash"),
    adapter: text("adapter"),
    result: auditResultEnum("result").notNull(),
    metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
    createdAt,
  },
  (table) => [
    index("audit_workspace_created_idx").on(table.workspaceId, table.createdAt),
    index("audit_correlation_idx").on(table.correlationId),
  ],
);

export const jobRuns = pgTable(
  "job_runs",
  {
    id: uuid("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    type: text("type").notNull(),
    status: jobStatusEnum("status").notNull().default("PENDING"),
    totalItems: integer("total_items").notNull(),
    processedItems: integer("processed_items").notNull().default(0),
    currentStep: text("current_step").notNull().default("INITIALIZE"),
    cancellationRequestedAt: timestamp("cancellation_requested_at", { withTimezone: true }),
    leaseOwner: text("lease_owner"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    fencingToken: integer("fencing_token").notNull().default(0),
    errorMessage: text("error_message"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("job_workspace_id_unique").on(table.workspaceId, table.id),
    index("job_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export const jobCheckpoints = pgTable(
  "job_checkpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobRunId: uuid("job_run_id").notNull(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    sequence: integer("sequence").notNull(),
    step: text("step").notNull(),
    cursor: integer("cursor").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt,
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.jobRunId],
      foreignColumns: [jobRuns.workspaceId, jobRuns.id],
      name: "job_checkpoint_workspace_job_fk",
    }).onDelete("cascade"),
    uniqueIndex("job_checkpoint_sequence_unique").on(table.jobRunId, table.sequence),
    index("job_checkpoint_latest_idx").on(table.jobRunId, table.sequence),
  ],
);

export const platformActions = pgTable(
  "platform_actions",
  {
    id: uuid("id").primaryKey(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    connectionId: text("connection_id"),
    adapterId: text("adapter_id").notNull().default("unavailable"),
    actionType: text("action_type").notNull(),
    targetExternalId: text("target_external_id"),
    capability: text("capability").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    payloadHash: text("payload_hash").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    businessOperationId: text("business_operation_id").notNull(),
    status: platformActionStatusEnum("status").notNull().default("DRAFT"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("platform_action_idempotency_unique").on(table.idempotencyKey),
    index("platform_action_workspace_status_idx").on(table.workspaceId, table.status),
  ],
);

export const approvalRequests = pgTable(
  "approval_requests",
  {
    id: uuid("id").primaryKey(),
    actionId: uuid("action_id")
      .notNull()
      .references(() => platformActions.id, { onDelete: "cascade" }),
    payloadHash: text("payload_hash").notNull(),
    status: approvalStatusEnum("status").notNull().default("PENDING"),
    decidedBy: text("decided_by"),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt,
  },
  (table) => [
    index("approval_action_status_idx").on(table.actionId, table.status),
    uniqueIndex("approval_action_payload_unique").on(table.actionId, table.payloadHash),
  ],
);

export const workerHeartbeats = pgTable("worker_heartbeats", {
  workerId: text("worker_id").primaryKey(),
  queueName: text("queue_name").notNull(),
  healthy: boolean("healthy").notNull().default(true),
  heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }).notNull().defaultNow(),
  metadata: jsonb("metadata").$type<Record<string, unknown>>().notNull().default({}),
});

export const products = pgTable(
  "products",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    sourceSku: text("source_sku").notNull(),
    title: text("title").notNull(),
    description: text("description"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("product_workspace_id_unique").on(table.workspaceId, table.id),
    uniqueIndex("product_workspace_sku_unique").on(table.workspaceId, table.sourceSku),
    index("product_workspace_idx").on(table.workspaceId),
  ],
);

export const productVariants = pgTable(
  "product_variants",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    productId: uuid("product_id").notNull(),
    sourceSku: text("source_sku").notNull(),
    name: text("name").notNull(),
    priceCents: integer("price_cents").notNull(),
    costCents: integer("cost_cents"),
    stock: integer("stock").notNull(),
    createdAt,
    updatedAt,
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.productId],
      foreignColumns: [products.workspaceId, products.id],
      name: "variant_workspace_product_fk",
    }).onDelete("cascade"),
    uniqueIndex("variant_workspace_sku_unique").on(table.workspaceId, table.sourceSku),
    index("variant_workspace_product_idx").on(table.workspaceId, table.productId),
  ],
);

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey(),
    jobRunId: uuid("job_run_id").notNull().unique(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    filename: text("filename").notNull(),
    fileHash: text("file_hash").notNull(),
    sourceContent: text("source_content").notNull(),
    status: importBatchStatusEnum("status").notNull().default("PENDING"),
    totalRows: integer("total_rows").notNull(),
    successCount: integer("success_count").notNull().default(0),
    failureCount: integer("failure_count").notNull().default(0),
    errorReportCsv: text("error_report_csv")
      .notNull()
      .default('"row","field","code","message","value"\r\n'),
    createdAt,
    updatedAt,
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.jobRunId],
      foreignColumns: [jobRuns.workspaceId, jobRuns.id],
      name: "import_batch_workspace_job_fk",
    }).onDelete("cascade"),
    uniqueIndex("import_batch_workspace_hash_unique").on(table.workspaceId, table.fileHash),
    index("import_batch_workspace_created_idx").on(table.workspaceId, table.createdAt),
  ],
);

export const contentRules = pgTable(
  "content_rules",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    term: text("term").notNull(),
    normalizedTerm: text("normalized_term").notNull(),
    severity: contentRuleSeverityEnum("severity").notNull(),
    category: text("category").notNull(),
    suggestion: text("suggestion"),
    enabled: boolean("enabled").notNull().default(true),
    builtIn: boolean("built_in").notNull().default(false),
    seedKey: text("seed_key"),
    sourceId: text("source_id"),
    createdAt,
    updatedAt,
  },
  (table) => [
    uniqueIndex("content_rule_workspace_term_unique").on(table.workspaceId, table.normalizedTerm),
    uniqueIndex("content_rule_workspace_seed_unique").on(table.workspaceId, table.seedKey),
    index("content_rule_workspace_enabled_idx").on(table.workspaceId, table.enabled),
  ],
);

export const contentScans = pgTable(
  "content_scans",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id),
    contentHash: text("content_hash").notNull(),
    characterCount: integer("character_count").notNull(),
    blockCount: integer("block_count").notNull(),
    warningCount: integer("warning_count").notNull(),
    truncated: boolean("truncated").notNull().default(false),
    createdAt,
  },
  (table) => [
    index("content_scan_workspace_created_idx").on(table.workspaceId, table.createdAt),
    index("content_scan_workspace_hash_idx").on(table.workspaceId, table.contentHash),
  ],
);

export const mobileInboxItems = pgTable(
  "mobile_inbox_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    idempotencyKey: uuid("idempotency_key").notNull(),
    contentText: text("content_text").notNull(),
    sourceApp: text("source_app"),
    kind: mobileInboxKindEnum("kind").notNull(),
    createdAt,
  },
  (table) => [
    uniqueIndex("mobile_inbox_workspace_idempotency_unique").on(
      table.workspaceId,
      table.idempotencyKey,
    ),
    index("mobile_inbox_workspace_created_idx").on(table.workspaceId, table.createdAt),
  ],
);

export const webPushSubscriptions = pgTable(
  "web_push_subscriptions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: text("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    createdAt,
    updatedAt,
  },
  (table) => [
    foreignKey({
      columns: [table.workspaceId, table.userId],
      foreignColumns: [workspaceMemberships.workspaceId, workspaceMemberships.userId],
      name: "web_push_subscription_membership_fk",
    }).onDelete("cascade"),
    uniqueIndex("web_push_subscription_workspace_endpoint_unique").on(
      table.workspaceId,
      table.endpoint,
    ),
    index("web_push_subscription_workspace_idx").on(table.workspaceId, table.createdAt),
  ],
);
