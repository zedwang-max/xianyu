import { z } from "zod";

const booleanString = z
  .enum(["true", "false"])
  .default("false")
  .transform((value) => value === "true");

const environmentSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  LOG_LEVEL: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
  API_HOST: z.string().default("127.0.0.1"),
  API_PORT: z.coerce.number().int().positive().max(65535).default(3000),
  WEB_ORIGIN: z.url().default("http://127.0.0.1:5173"),
  DATABASE_URL: z.string().min(1).default("postgres://xianyu:xianyu@127.0.0.1:5432/xianyu"),
  REDIS_URL: z.url().default("redis://127.0.0.1:6379"),
  BUILD_COMMIT: z.string().trim().min(1).max(100).default("development"),
  PLATFORM_WRITES_ENABLED: booleanString,
  AI_PROVIDER: z.enum(["template"]).default("template"),
});

export type AppConfig = z.infer<typeof environmentSchema>;

export function loadConfig(environment: NodeJS.ProcessEnv = process.env): AppConfig {
  return environmentSchema.parse(environment);
}
