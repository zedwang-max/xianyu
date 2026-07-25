import {
  boolean,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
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

export const workspaces = pgTable("workspaces", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  ownerUserId: text("owner_user_id").notNull(),
  status: workspaceStatusEnum("status").notNull().default("ACTIVE"),
  createdAt,
  updatedAt,
});

export const auditEvents = pgTable(
  "audit_events",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    workspaceId: uuid("workspace_id")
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
    workspaceId: text("workspace_id").notNull(),
    type: text("type").notNull(),
    status: jobStatusEnum("status").notNull().default("PENDING"),
    totalItems: integer("total_items").notNull(),
    processedItems: integer("processed_items").notNull().default(0),
    currentStep: text("current_step").notNull().default("INITIALIZE"),
    cancellationRequestedAt: timestamp("cancellation_requested_at", { withTimezone: true }),
    leaseOwner: text("lease_owner"),
    leaseExpiresAt: timestamp("lease_expires_at", { withTimezone: true }),
    heartbeatAt: timestamp("heartbeat_at", { withTimezone: true }),
    errorMessage: text("error_message"),
    createdAt,
    updatedAt,
  },
  (table) => [index("job_workspace_status_idx").on(table.workspaceId, table.status)],
);

export const jobCheckpoints = pgTable(
  "job_checkpoints",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobRunId: uuid("job_run_id")
      .notNull()
      .references(() => jobRuns.id, { onDelete: "cascade" }),
    sequence: integer("sequence").notNull(),
    step: text("step").notNull(),
    cursor: integer("cursor").notNull(),
    data: jsonb("data").$type<Record<string, unknown>>().notNull().default({}),
    createdAt,
  },
  (table) => [
    uniqueIndex("job_checkpoint_sequence_unique").on(table.jobRunId, table.sequence),
    index("job_checkpoint_latest_idx").on(table.jobRunId, table.sequence),
  ],
);

export const platformActions = pgTable(
  "platform_actions",
  {
    id: uuid("id").primaryKey(),
    workspaceId: text("workspace_id").notNull(),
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
