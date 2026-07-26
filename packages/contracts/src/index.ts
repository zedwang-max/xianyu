import { z } from "zod";

export const resourceIdSchema = z.string().uuid();
export const loginNameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9_.-]{3,64}$/);
export const passwordSchema = z.string().min(12).max(128);
export const invitationCodeSchema = z.string().min(16).max(200);

export const registerSchema = z.object({
  invitationCode: invitationCodeSchema,
  loginName: loginNameSchema,
  password: passwordSchema,
  displayName: z.string().trim().min(1).max(100),
});

export const loginSchema = z.object({
  loginName: loginNameSchema,
  password: passwordSchema,
});

export const createInvitationSchema = z.object({
  role: z.enum(["ADMIN", "MEMBER"]).default("MEMBER"),
  expiresInHours: z.number().int().min(1).max(168).default(24),
});

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  service: z.string(),
  timestamp: z.iso.datetime(),
  build: z.object({ commit: z.string().min(1) }),
  checks: z.record(z.string(), z.enum(["ok", "error", "disabled"])).optional(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const createDemoJobSchema = z.object({
  workspaceId: z.string().min(1).default("local-workspace"),
  totalItems: z.number().int().min(1).max(1000).default(20),
});

export type CreateDemoJobInput = z.infer<typeof createDemoJobSchema>;

export const catalogImportWorkspaceSchema = z.string().trim().min(1).max(100);
export const catalogImportFilenameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .regex(/\.csv$/i, "只支持 CSV 文件");

export const catalogImportStatusSchema = z.object({
  id: z.string().uuid(),
  jobRunId: z.string().uuid(),
  workspaceId: catalogImportWorkspaceSchema,
  filename: catalogImportFilenameSchema,
  fileHash: z.string().regex(/^[a-f0-9]{64}$/),
  status: z.enum([
    "PENDING",
    "RUNNING",
    "CANCELLATION_REQUESTED",
    "CANCELLED",
    "COMPLETED",
    "FAILED",
  ]),
  totalRows: z.number().int().nonnegative(),
  processedRows: z.number().int().nonnegative(),
  successCount: z.number().int().nonnegative(),
  failureCount: z.number().int().nonnegative(),
  duplicate: z.boolean().optional(),
});

export type CatalogImportStatus = z.infer<typeof catalogImportStatusSchema>;

export const contentRiskWorkspaceSchema = z.string().trim().min(1).max(100);
export const contentRuleIdSchema = z.string().uuid();

export const createContentRuleSchema = z.object({
  term: z.string().trim().min(2).max(64),
  severity: z.enum(["WARN", "BLOCK"]),
  category: z.string().trim().min(1).max(64),
  suggestion: z.string().trim().max(200).optional(),
});

export type CreateContentRuleInput = z.infer<typeof createContentRuleSchema>;

export const contentRiskScanSchema = z.object({
  text: z.string().min(1).max(10_000),
});

export type ContentRiskScanInput = z.infer<typeof contentRiskScanSchema>;

export const mobileInboxKindSchema = z.enum(["buyer_message", "sourcing_lead"]);

export const createMobileInboxItemSchema = z.object({
  idempotencyKey: z.string().uuid(),
  contentText: z.string().min(1).max(20_000),
  sourceApp: z.string().trim().min(1).max(120).optional(),
  kind: mobileInboxKindSchema,
});

export type CreateMobileInboxItemInput = z.infer<typeof createMobileInboxItemSchema>;

export const pushSubscriptionSchema = z.object({
  endpoint: z
    .url()
    .max(2_000)
    .refine((value) => new URL(value).protocol === "https:", {
      message: "Push endpoint must use HTTPS",
    }),
  expirationTime: z.number().nonnegative().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(20).max(500),
    auth: z.string().min(8).max(200),
  }),
});

export const pushUnsubscribeSchema = z.object({
  endpoint: z
    .url()
    .max(2_000)
    .refine((value) => new URL(value).protocol === "https:", {
      message: "Push endpoint must use HTTPS",
    }),
});

export const pushNotificationSchema = z.object({
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(500),
  url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .refine((value) => value.startsWith("/") && !value.startsWith("//"), {
      message: "Notification URL must be a same-origin relative path",
    }),
});
