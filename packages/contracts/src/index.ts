import { z } from "zod";

export const healthResponseSchema = z.object({
  status: z.enum(["ok", "degraded", "error"]),
  service: z.string(),
  timestamp: z.iso.datetime(),
  checks: z.record(z.string(), z.enum(["ok", "error", "disabled"])).optional(),
});

export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const createDemoJobSchema = z.object({
  workspaceId: z.string().min(1).default("local-workspace"),
  totalItems: z.number().int().min(1).max(1000).default(20),
});

export type CreateDemoJobInput = z.infer<typeof createDemoJobSchema>;
