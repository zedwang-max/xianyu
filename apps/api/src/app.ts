import { createHash, randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import Fastify from "fastify";
import {
  catalogImportFilenameSchema,
  contentRiskScanSchema,
  contentRuleIdSchema,
  createContentRuleSchema,
  createDemoJobSchema,
} from "@xianyu/contracts";
import {
  AuthRepository,
  CatalogRepository,
  ContentRiskRepository,
  JobRunRepository,
  createDatabase,
} from "@xianyu/db";
import {
  CatalogCsvValidationError,
  ContentRiskValidationError,
  MAX_CATALOG_CSV_BYTES,
  createJobRun,
  normalizeContentRiskTerm,
  parseCatalogCsv,
  scanContentRisk,
} from "@xianyu/domain";
import { createLogger } from "@xianyu/observability";
import { PlatformAdapterRegistry } from "@xianyu/platform";
import { DEMO_JOB_QUEUE, createCatalogImportQueue, createDemoJobQueue } from "@xianyu/queue";
import type { AppConfig } from "@xianyu/config";
import type { AuthenticatedWorkspaceContext } from "@xianyu/db";

export function buildApp(config: AppConfig) {
  const logger = createLogger(config.LOG_LEVEL);
  const app = Fastify({
    loggerInstance: logger,
    genReqId: (request) => {
      const correlationId = request.headers["x-correlation-id"];
      return typeof correlationId === "string" && correlationId.length > 0
        ? correlationId
        : randomUUID();
    },
  });
  const { db, sql } = createDatabase(config.DATABASE_URL);
  const authRepository = new AuthRepository(db);
  const repository = new JobRunRepository(db);
  const catalogRepository = new CatalogRepository(db);
  const contentRiskRepository = new ContentRiskRepository(db);
  const { connection, queue } = createDemoJobQueue(config.REDIS_URL);
  const { connection: catalogConnection, queue: catalogQueue } = createCatalogImportQueue(
    config.REDIS_URL,
  );
  const adapterRegistry = new PlatformAdapterRegistry();
  const authContexts = new WeakMap<object, AuthenticatedWorkspaceContext>();
  const getAuthContext = (request: object) => {
    const context = authContexts.get(request);
    if (!context) throw new Error("Authenticated workspace context is missing");
    return context;
  };

  app.register(cors, { origin: config.WEB_ORIGIN });
  app.addContentTypeParser(
    ["text/csv", "application/csv"],
    { parseAs: "buffer", bodyLimit: MAX_CATALOG_CSV_BYTES },
    (_request, body, done) => done(null, body),
  );

  app.addHook("onSend", (request, reply, _payload, done) => {
    reply.header("x-correlation-id", request.id);
    done();
  });

  app.addHook("preHandler", async (request, reply) => {
    if (!request.url.startsWith("/api/") || request.url === "/api/capabilities") return;

    const authorization = request.headers.authorization;
    const workspaceSelector = request.headers["x-workspace-id"];
    if (
      typeof authorization !== "string" ||
      !authorization.startsWith("Bearer ") ||
      authorization.length <= "Bearer ".length
    ) {
      return reply.code(401).send({
        code: "AUTHENTICATION_REQUIRED",
        message: "需要有效登录会话",
        correlationId: request.id,
      });
    }
    if (typeof workspaceSelector !== "string" || workspaceSelector.trim().length === 0) {
      return reply.code(400).send({
        code: "WORKSPACE_REQUIRED",
        message: "需要选择 workspace",
        correlationId: request.id,
      });
    }

    const tokenHash = createHash("sha256")
      .update(authorization.slice("Bearer ".length), "utf8")
      .digest("hex");
    const result = await authRepository.authenticate(tokenHash, workspaceSelector.trim());
    if (result.kind === "invalid_session") {
      return reply.code(401).send({
        code: "INVALID_SESSION",
        message: "登录会话无效或已过期",
        correlationId: request.id,
      });
    }
    if (result.kind === "forbidden_workspace") {
      return reply.code(403).send({
        code: "WORKSPACE_FORBIDDEN",
        message: "无权访问该 workspace",
        correlationId: request.id,
      });
    }
    authContexts.set(request, result.context);
  });

  app.get("/health/live", () => ({
    status: "ok",
    service: "api",
    timestamp: new Date().toISOString(),
    build: { commit: config.BUILD_COMMIT },
  }));

  app.get("/health/ready", async (_request, reply) => {
    const checks: Record<string, "ok" | "error"> = {
      postgres: "error",
      redis: "error",
      worker: "error",
    };
    try {
      await sql`select 1`;
      checks.postgres = "ok";
    } catch (error) {
      app.log.warn({ error }, "PostgreSQL readiness check failed");
    }
    try {
      checks.redis = (await connection.ping()) === "PONG" ? "ok" : "error";
    } catch (error) {
      app.log.warn({ error }, "Redis readiness check failed");
    }
    try {
      const heartbeat = await repository.latestWorkerHeartbeat(DEMO_JOB_QUEUE);
      checks.worker =
        heartbeat &&
        Date.now() - heartbeat.heartbeatAt.getTime() < 30_000 &&
        heartbeat.metadata.buildCommit === config.BUILD_COMMIT
          ? "ok"
          : "error";
    } catch (error) {
      app.log.warn({ error }, "Worker readiness check failed");
    }
    const status = Object.values(checks).every((check) => check === "ok") ? "ok" : "degraded";
    if (status !== "ok") reply.code(503);
    return {
      status,
      service: "api",
      timestamp: new Date().toISOString(),
      build: { commit: config.BUILD_COMMIT },
      checks,
    };
  });

  app.get("/api/capabilities", async () => {
    const adapters = await Promise.all(
      adapterRegistry.list().map(async (adapter) => ({
        id: adapter.id,
        capabilities: await adapter.describeCapabilities(),
      })),
    );
    return {
      platformWritesEnabled: config.PLATFORM_WRITES_ENABLED,
      adapters,
      warning: "默认无官方平台权限；不得使用 Cookie、私有接口、爬虫或 RPA 作为替代。",
    };
  });

  app.post("/api/jobs/demo", async (request, reply) => {
    const context = getAuthContext(request);
    const parsed = createDemoJobSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({
        code: "INVALID_REQUEST",
        message: "演示任务参数不合法",
        details: parsed.error.flatten(),
        correlationId: request.id,
      });
    }
    const run = createJobRun({
      workspaceId: context.workspaceId,
      totalItems: parsed.data.totalItems,
      type: "demo-resumable-job",
    });
    await repository.create({
      id: run.id,
      workspaceId: run.workspaceId,
      type: run.type,
      totalItems: run.totalItems,
    });
    await queue.add(
      "process-demo-items",
      { jobRunId: run.id, workspaceId: context.workspaceId },
      {
        jobId: run.id,
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    return reply.code(202).send({ jobRunId: run.id, status: run.status });
  });

  app.post("/api/imports/catalog", async (request, reply) => {
    const context = getAuthContext(request);
    let decodedFilename = "catalog.csv";
    try {
      decodedFilename = decodeURIComponent(
        typeof request.headers["x-file-name"] === "string"
          ? request.headers["x-file-name"]
          : decodedFilename,
      );
    } catch {
      return reply.code(400).send({
        code: "INVALID_FILENAME",
        message: "CSV 文件名编码不合法",
        correlationId: request.id,
      });
    }
    const filenameResult = catalogImportFilenameSchema.safeParse(decodedFilename);
    if (!filenameResult.success || !Buffer.isBuffer(request.body)) {
      return reply.code(400).send({
        code: "INVALID_IMPORT_REQUEST",
        message: "需要 workspace、CSV 文件名和 text/csv 文件内容",
        correlationId: request.id,
      });
    }

    let parsed;
    try {
      parsed = parseCatalogCsv(request.body);
    } catch (error) {
      if (error instanceof CatalogCsvValidationError) {
        return reply.code(error.code === "FILE_TOO_LARGE" ? 413 : 400).send({
          code: error.code,
          message: error.message,
          correlationId: request.id,
        });
      }
      throw error;
    }

    const created = await catalogRepository.createImport({
      id: randomUUID(),
      jobRunId: randomUUID(),
      workspaceId: context.workspaceId,
      filename: filenameResult.data,
      fileHash: parsed.fileHash,
      sourceContent: parsed.text,
      totalRows: parsed.entries.length,
    });
    await catalogQueue.add(
      "process-catalog-csv",
      { jobRunId: created.batch.jobRunId, workspaceId: context.workspaceId },
      {
        jobId: created.batch.jobRunId,
        attempts: 5,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: 100,
        removeOnFail: 100,
      },
    );
    return reply.code(created.duplicate ? 200 : 202).send({
      id: created.batch.id,
      jobRunId: created.batch.jobRunId,
      workspaceId: created.batch.workspaceId,
      filename: created.batch.filename,
      fileHash: created.batch.fileHash,
      status: created.batch.status,
      totalRows: created.batch.totalRows,
      processedRows: created.batch.successCount + created.batch.failureCount,
      successCount: created.batch.successCount,
      failureCount: created.batch.failureCount,
      duplicate: created.duplicate,
    });
  });

  app.get<{ Params: { id: string } }>("/api/imports/catalog/:id", async (request, reply) => {
    const context = getAuthContext(request);
    const found = await catalogRepository.findImport(request.params.id, context.workspaceId);
    if (!found) {
      return reply.code(404).send({
        code: "IMPORT_NOT_FOUND",
        message: "未找到导入任务",
        correlationId: request.id,
      });
    }
    return {
      id: found.batch.id,
      jobRunId: found.batch.jobRunId,
      workspaceId: found.batch.workspaceId,
      filename: found.batch.filename,
      fileHash: found.batch.fileHash,
      status: found.job.status,
      totalRows: found.batch.totalRows,
      processedRows: found.job.processedItems,
      successCount: found.batch.successCount,
      failureCount: found.batch.failureCount,
    };
  });

  app.post<{ Params: { id: string } }>(
    "/api/imports/catalog/:id/cancel",
    async (request, reply) => {
      const context = getAuthContext(request);
      const found = await catalogRepository.findImport(request.params.id, context.workspaceId);
      if (!found) {
        return reply.code(404).send({
          code: "IMPORT_NOT_FOUND",
          message: "未找到导入任务",
          correlationId: request.id,
        });
      }
      const cancellation = await repository.requestCancellation(found.batch.jobRunId, {
        workspaceId: context.workspaceId,
        actorId: context.userId,
        correlationId: request.id,
      });
      if (cancellation.kind === "conflict") {
        return reply.code(409).send({
          code: "ILLEGAL_JOB_TRANSITION",
          id: found.batch.id,
          status: cancellation.job.status,
          correlationId: request.id,
        });
      }
      if (cancellation.kind === "not_found") {
        return reply.code(404).send({ code: "IMPORT_NOT_FOUND", correlationId: request.id });
      }
      return reply.code(202).send({ id: found.batch.id, status: cancellation.job.status });
    },
  );

  app.get<{ Params: { id: string } }>(
    "/api/imports/catalog/:id/errors.csv",
    async (request, reply) => {
      const context = getAuthContext(request);
      const found = await catalogRepository.findImport(request.params.id, context.workspaceId);
      if (!found) {
        return reply.code(404).send({ code: "IMPORT_NOT_FOUND", message: "未找到导入任务" });
      }
      return reply
        .type("text/csv; charset=utf-8")
        .header(
          "content-disposition",
          `attachment; filename="catalog-import-${found.batch.id}.csv"`,
        )
        .send(found.batch.errorReportCsv);
    },
  );

  app.get("/api/content-rules", async (request) => {
    const context = getAuthContext(request);
    return { rules: await contentRiskRepository.listRules(context.workspaceId) };
  });

  app.post<{ Body: unknown }>("/api/content-rules", async (request, reply) => {
    const context = getAuthContext(request);
    const input = createContentRuleSchema.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send({
        code: "INVALID_CONTENT_RULE",
        message: "规则词、级别、分类或建议不合法",
        correlationId: request.id,
      });
    }
    const normalizedTerm = normalizeContentRiskTerm(input.data.term);
    if (normalizedTerm.length < 2) {
      return reply.code(400).send({
        code: "INVALID_CONTENT_RULE",
        message: "规则词归一化后至少需要 2 个字符",
        correlationId: request.id,
      });
    }
    const created = await contentRiskRepository.createRule({
      workspaceId: context.workspaceId,
      term: input.data.term,
      normalizedTerm,
      severity: input.data.severity,
      category: input.data.category,
      ...(input.data.suggestion ? { suggestion: input.data.suggestion } : {}),
    });
    if (created.duplicate) {
      return reply.code(409).send({
        code: "DUPLICATE_CONTENT_RULE",
        message: "当前 workspace 已存在归一化后的相同规则",
        correlationId: request.id,
      });
    }
    return reply.code(201).send(created.rule);
  });

  app.post<{ Params: { id: string } }>("/api/content-rules/:id/disable", async (request, reply) => {
    const context = getAuthContext(request);
    const ruleId = contentRuleIdSchema.safeParse(request.params.id);
    if (!ruleId.success) {
      return reply.code(400).send({
        code: "INVALID_CONTENT_RULE",
        message: "workspace 或规则 ID 不合法",
        correlationId: request.id,
      });
    }
    const rule = await contentRiskRepository.disableRule(ruleId.data, context.workspaceId);
    if (!rule) {
      return reply.code(404).send({
        code: "CONTENT_RULE_NOT_FOUND",
        message: "未找到规则",
        correlationId: request.id,
      });
    }
    return rule;
  });

  app.post<{ Body: unknown }>("/api/content-risk/scan", async (request, reply) => {
    const context = getAuthContext(request);
    const input = contentRiskScanSchema.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send({
        code: "INVALID_CONTENT_SCAN",
        message: "workspace 或扫描文本不合法",
        correlationId: request.id,
      });
    }

    try {
      const result = scanContentRisk(
        input.data.text,
        await contentRiskRepository.listActiveRules(context.workspaceId),
      );
      const contentHash = createHash("sha256").update(input.data.text, "utf8").digest("hex");
      const scan = await contentRiskRepository.recordScan({
        workspaceId: context.workspaceId,
        contentHash,
        characterCount: input.data.text.length,
        blockCount: result.blockCount,
        warningCount: result.warningCount,
        truncated: result.truncated,
      });
      return { id: scan.id, contentHash, ...result };
    } catch (error) {
      if (error instanceof ContentRiskValidationError) {
        return reply.code(400).send({
          code: error.code,
          message: error.message,
          correlationId: request.id,
        });
      }
      throw error;
    }
  });

  app.get<{ Params: { id: string } }>("/api/jobs/:id", async (request, reply) => {
    const context = getAuthContext(request);
    const job = await repository.find(request.params.id, context.workspaceId);
    if (!job) {
      return reply.code(404).send({
        code: "JOB_NOT_FOUND",
        message: "未找到任务",
        correlationId: request.id,
      });
    }
    return job;
  });

  app.post<{ Params: { id: string } }>("/api/jobs/:id/cancel", async (request, reply) => {
    const context = getAuthContext(request);
    const result = await repository.requestCancellation(request.params.id, {
      workspaceId: context.workspaceId,
      actorId: context.userId,
      correlationId: request.id,
    });
    if (result.kind === "not_found") {
      return reply.code(404).send({
        code: "JOB_NOT_FOUND",
        message: "未找到任务",
        correlationId: request.id,
      });
    }
    if (result.kind === "conflict") {
      return reply.code(409).send({
        code: "ILLEGAL_JOB_TRANSITION",
        status: result.job.status,
        correlationId: request.id,
      });
    }
    return reply.code(202).send(result.job);
  });

  app.setErrorHandler((error, request, reply) => {
    const statusCode =
      typeof error === "object" && error !== null && "statusCode" in error
        ? (error as { statusCode?: unknown }).statusCode
        : undefined;
    if (statusCode === 413) {
      void reply.code(413).send({
        code: "FILE_TOO_LARGE",
        message: `CSV 文件不得超过 ${MAX_CATALOG_CSV_BYTES} 字节`,
        correlationId: request.id,
      });
      return;
    }
    if (typeof statusCode === "number" && statusCode >= 400 && statusCode < 500) {
      const code =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof (error as { code?: unknown }).code === "string"
          ? (error as { code: string }).code
          : "INVALID_REQUEST";
      void reply.code(statusCode).send({
        code,
        message: "请求格式不受支持",
        correlationId: request.id,
      });
      return;
    }
    request.log.error({ error }, "Unhandled API error");
    void reply.code(500).send({
      code: "INTERNAL_ERROR",
      message: "服务暂时不可用",
      correlationId: request.id,
    });
  });

  app.addHook("onClose", async () => {
    await queue.close();
    await catalogQueue.close();
    await connection.quit();
    await catalogConnection.quit();
    await sql.end();
  });

  return app;
}
