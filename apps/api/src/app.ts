import { createHash, randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import rateLimit from "@fastify/rate-limit";
import Fastify, { type FastifyReply } from "fastify";
import { normalizeLocalContentRiskTerm, scanLocalContentRisk } from "@xianyu/application";
import {
  catalogImportFilenameSchema,
  contentRiskScanSchema,
  contentRuleIdSchema,
  createMobileInboxItemSchema,
  createInvitationSchema,
  createContentRuleSchema,
  createDemoJobSchema,
  loginSchema,
  pushNotificationSchema,
  pushSubscriptionSchema,
  pushUnsubscribeSchema,
  registerSchema,
  resourceIdSchema,
} from "@xianyu/contracts";
import {
  AuthRepository,
  CatalogRepository,
  ContentRiskRepository,
  JobRunRepository,
  MobileRepository,
  createDatabase,
} from "@xianyu/db";
import {
  CatalogCsvValidationError,
  ContentRiskValidationError,
  MAX_CATALOG_CSV_BYTES,
  createJobRun,
  parseCatalogCsv,
} from "@xianyu/domain";
import { createLogger } from "@xianyu/observability";
import { PlatformAdapterRegistry } from "@xianyu/platform";
import {
  DEMO_JOB_QUEUE,
  createCatalogImportQueue,
  createDemoJobQueue,
  createJobOptions,
} from "@xianyu/queue";
import type { AppConfig } from "@xianyu/config";
import type { AuthenticatedWorkspaceContext } from "@xianyu/db";
import {
  clearSessionCookie,
  createOpaqueSecret,
  createSessionCookie,
  hashOpaqueSecret,
  hashPassword,
  readSessionCookie,
  verifyPassword,
} from "./auth.js";
import { WebPushService, type SendPushNotification } from "./push.js";

const correlationIdPattern = /^[\w-]{1,64}$/;
const authenticationPublicPaths = new Set([
  "/api/capabilities",
  "/api/auth/register",
  "/api/auth/login",
  "/api/auth/logout",
]);

export function buildApp(
  config: AppConfig,
  dependencies: { sendPushNotification?: SendPushNotification } = {},
) {
  const logger = createLogger(config.LOG_LEVEL);
  const app = Fastify({
    loggerInstance: logger,
    genReqId: (request) => {
      const correlationId = request.headers["x-correlation-id"];
      return typeof correlationId === "string" && correlationIdPattern.test(correlationId)
        ? correlationId
        : randomUUID();
    },
  });
  const { db, sql } = createDatabase(config.DATABASE_URL);
  const authRepository = new AuthRepository(db);
  const repository = new JobRunRepository(db);
  const catalogRepository = new CatalogRepository(db);
  const contentRiskRepository = new ContentRiskRepository(db);
  const mobileRepository = new MobileRepository(db);
  const pushService = new WebPushService(config, dependencies.sendPushNotification);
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
  const secureCookies = config.NODE_ENV === "production";
  const sessionMaxAgeSeconds = config.SESSION_TTL_HOURS * 60 * 60;
  const dummyPasswordHash = hashPassword("not-a-real-user-password");

  app.register(cors, { origin: config.WEB_ORIGIN, credentials: true });
  app.register(rateLimit, { global: false });
  app.addContentTypeParser(
    ["text/csv", "application/csv"],
    { parseAs: "buffer", bodyLimit: MAX_CATALOG_CSV_BYTES },
    (_request, body, done) => done(null, body),
  );

  app.addHook("onSend", (request, reply, _payload, done) => {
    reply.header("x-correlation-id", request.id);
    done();
  });

  app.addHook("onRequest", async (request, reply) => {
    const suppliedCorrelationId = request.headers["x-correlation-id"];
    if (
      suppliedCorrelationId !== undefined &&
      (typeof suppliedCorrelationId !== "string" ||
        !correlationIdPattern.test(suppliedCorrelationId))
    ) {
      return reply.code(400).send({
        code: "INVALID_CORRELATION_ID",
        message: "x-correlation-id 必须为 1 到 64 位字母、数字、下划线或连字符",
        correlationId: request.id,
      });
    }

    const path = request.url.split("?")[0]!;
    if (!path.startsWith("/api/") || authenticationPublicPaths.has(path)) return;

    const authorization = request.headers.authorization;
    const workspaceSelector = request.headers["x-workspace-id"];
    const bearerToken =
      typeof authorization !== "string" ||
      !authorization.startsWith("Bearer ") ||
      authorization.length <= "Bearer ".length
        ? undefined
        : authorization.slice("Bearer ".length);
    const sessionToken = readSessionCookie(request.headers.cookie) ?? bearerToken;
    if (!sessionToken) {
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

    const tokenHash = hashOpaqueSecret(sessionToken);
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

  const issueSession = async (userId: string, reply: FastifyReply) => {
    const token = createOpaqueSecret();
    const expiresAt = new Date(Date.now() + sessionMaxAgeSeconds * 1000);
    await authRepository.createSession({
      userId,
      tokenHash: hashOpaqueSecret(token),
      expiresAt,
    });
    reply.header("set-cookie", createSessionCookie(token, sessionMaxAgeSeconds, secureCookies));
    return expiresAt;
  };
  const sessionCleanupTimer = setInterval(
    () => {
      void authRepository.cleanupExpiredSessions().catch((error) => {
        app.log.warn({ error }, "Authentication session cleanup failed");
      });
    },
    15 * 60 * 1000,
  );
  sessionCleanupTimer.unref();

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

  app.post<{ Body: unknown }>(
    "/api/auth/register",
    { config: { rateLimit: { max: 5, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = registerSchema.safeParse(request.body);
      if (!input.success) {
        return reply.code(400).send({
          code: "INVALID_REGISTRATION",
          message: "邀请码、登录名、密码或显示名称不符合要求",
          correlationId: request.id,
        });
      }

      const userId = randomUUID();
      const passwordHash = await hashPassword(input.data.password);
      const registration = {
        userId,
        loginName: input.data.loginName,
        passwordHash,
        displayName: input.data.displayName,
      };
      try {
        const isBootstrapInvite =
          config.BOOTSTRAP_INVITE_CODE !== undefined &&
          hashOpaqueSecret(input.data.invitationCode) ===
            hashOpaqueSecret(config.BOOTSTRAP_INVITE_CODE);
        const result = isBootstrapInvite
          ? await authRepository.registerBootstrap({
              ...registration,
              workspaceId: randomUUID(),
              workspaceName: config.BOOTSTRAP_WORKSPACE_NAME,
            })
          : await authRepository.registerWithInvite({
              ...registration,
              codeHash: hashOpaqueSecret(input.data.invitationCode),
            });
        if (result.kind !== "registered") {
          return reply.code(403).send({
            code: "INVALID_INVITATION",
            message: "邀请码无效、已使用或已过期",
            correlationId: request.id,
          });
        }
        const expiresAt = await issueSession(userId, reply);
        return reply.code(201).send({
          user: { id: userId, displayName: input.data.displayName },
          workspaces: [result.workspace],
          expiresAt: expiresAt.toISOString(),
        });
      } catch (error) {
        const code =
          typeof error === "object" && error !== null && "code" in error
            ? (error as { code?: unknown }).code
            : undefined;
        if (code === "23505") {
          return reply.code(409).send({
            code: "LOGIN_NAME_UNAVAILABLE",
            message: "该登录名不可用",
            correlationId: request.id,
          });
        }
        throw error;
      }
    },
  );

  app.post<{ Body: unknown }>(
    "/api/auth/login",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const input = loginSchema.safeParse(request.body);
      const credential = input.success
        ? await authRepository.findCredential(input.data.loginName)
        : undefined;
      const passwordMatches = await verifyPassword(
        input.success ? input.data.password : ["invalid", "password", "placeholder"].join("-"),
        credential?.passwordHash ?? (await dummyPasswordHash),
      );
      const valid = input.success && credential !== undefined && passwordMatches;
      if (!valid || !credential) {
        return reply.code(401).send({
          code: "INVALID_CREDENTIALS",
          message: "登录名或密码错误",
          correlationId: request.id,
        });
      }
      const workspacesForUser = await authRepository.listUserWorkspaces(credential.userId);
      if (workspacesForUser.length === 0) {
        return reply.code(403).send({
          code: "NO_ACTIVE_WORKSPACE",
          message: "账号没有可用 workspace",
          correlationId: request.id,
        });
      }
      const expiresAt = await issueSession(credential.userId, reply);
      return {
        user: { id: credential.userId },
        workspaces: workspacesForUser,
        expiresAt: expiresAt.toISOString(),
      };
    },
  );

  app.post("/api/auth/logout", async (request, reply) => {
    const authorization = request.headers.authorization;
    const bearerToken =
      typeof authorization === "string" && authorization.startsWith("Bearer ")
        ? authorization.slice("Bearer ".length)
        : undefined;
    const token = readSessionCookie(request.headers.cookie) ?? bearerToken;
    if (token) await authRepository.revokeSession(hashOpaqueSecret(token));
    reply.header("set-cookie", clearSessionCookie(secureCookies));
    return reply.code(204).send();
  });

  app.get("/api/auth/session", async (request) => {
    const context = getAuthContext(request);
    return {
      user: { id: context.userId },
      workspace: {
        id: context.workspaceId,
        role: context.role,
      },
      workspaces: await authRepository.listUserWorkspaces(context.userId),
    };
  });

  app.post<{ Body: unknown }>("/api/auth/invitations", async (request, reply) => {
    const context = getAuthContext(request);
    if (!["OWNER", "ADMIN"].includes(context.role)) {
      return reply.code(403).send({
        code: "INVITATION_FORBIDDEN",
        message: "只有 workspace 管理员可以创建邀请码",
        correlationId: request.id,
      });
    }
    const input = createInvitationSchema.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send({
        code: "INVALID_INVITATION_REQUEST",
        message: "邀请码角色或有效期不符合要求",
        correlationId: request.id,
      });
    }
    const invitationCode = createOpaqueSecret();
    const expiresAt = new Date(Date.now() + input.data.expiresInHours * 60 * 60 * 1000);
    const invitation = await authRepository.createInvitation({
      workspaceId: context.workspaceId,
      createdByUserId: context.userId,
      codeHash: hashOpaqueSecret(invitationCode),
      role: input.data.role,
      expiresAt,
    });
    return reply.code(201).send({ ...invitation, invitationCode });
  });

  app.get("/api/mobile/config", () => ({
    push: {
      enabled: pushService.enabled,
      ...(pushService.publicKey ? { publicKey: pushService.publicKey } : {}),
    },
  }));

  app.get("/api/mobile-inbox", async (request) => {
    const context = getAuthContext(request);
    const items = await mobileRepository.listInboxItems(context.workspaceId);
    return {
      items: items.map((item) => ({
        id: item.id,
        contentText: item.contentText,
        sourceApp: item.sourceApp,
        kind: item.kind,
        createdAt: item.createdAt,
      })),
    };
  });

  app.post<{ Body: unknown }>("/api/mobile-inbox", async (request, reply) => {
    const context = getAuthContext(request);
    const input = createMobileInboxItemSchema.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send({
        code: "INVALID_MOBILE_INBOX_ITEM",
        message: "分享内容、来源、类型或幂等键不合法",
        correlationId: request.id,
      });
    }
    const created = await mobileRepository.createInboxItem({
      workspaceId: context.workspaceId,
      idempotencyKey: input.data.idempotencyKey,
      contentText: input.data.contentText,
      kind: input.data.kind,
      ...(input.data.sourceApp ? { sourceApp: input.data.sourceApp } : {}),
    });
    return reply.code(created.duplicate ? 200 : 201).send({
      id: created.item.id,
      contentText: created.item.contentText,
      sourceApp: created.item.sourceApp,
      kind: created.item.kind,
      createdAt: created.item.createdAt,
      duplicate: created.duplicate,
    });
  });

  app.post<{ Body: unknown }>("/api/mobile/push/subscriptions", async (request, reply) => {
    const context = getAuthContext(request);
    if (!pushService.enabled) {
      return reply.code(503).send({
        code: "PUSH_NOT_CONFIGURED",
        message: "服务器尚未配置 Web Push",
        correlationId: request.id,
      });
    }
    const input = pushSubscriptionSchema.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send({
        code: "INVALID_PUSH_SUBSCRIPTION",
        message: "浏览器推送订阅不合法",
        correlationId: request.id,
      });
    }
    await mobileRepository.upsertPushSubscription({
      workspaceId: context.workspaceId,
      userId: context.userId,
      endpoint: input.data.endpoint,
      p256dh: input.data.keys.p256dh,
      auth: input.data.keys.auth,
      ...(input.data.expirationTime ? { expiresAt: new Date(input.data.expirationTime) } : {}),
    });
    return reply.code(204).send();
  });

  app.post<{ Body: unknown }>("/api/mobile/push/unsubscribe", async (request, reply) => {
    const context = getAuthContext(request);
    const input = pushUnsubscribeSchema.safeParse(request.body);
    if (!input.success) {
      return reply.code(400).send({
        code: "INVALID_PUSH_SUBSCRIPTION",
        message: "浏览器推送订阅不合法",
        correlationId: request.id,
      });
    }
    await mobileRepository.deletePushSubscription(context.workspaceId, input.data.endpoint);
    return reply.code(204).send();
  });

  app.post<{ Body: unknown }>(
    "/api/mobile/push/send",
    { config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request, reply) => {
      const context = getAuthContext(request);
      if (!pushService.enabled) {
        return reply.code(503).send({
          code: "PUSH_NOT_CONFIGURED",
          message: "服务器尚未配置 Web Push",
          correlationId: request.id,
        });
      }
      const input = pushNotificationSchema.safeParse(request.body);
      if (!input.success) {
        return reply.code(400).send({
          code: "INVALID_PUSH_NOTIFICATION",
          message: "通知标题、正文或打开路径不合法",
          correlationId: request.id,
        });
      }

      let sent = 0;
      let expired = 0;
      let failed = 0;
      const subscriptions = await mobileRepository.listPushSubscriptions(context.workspaceId);
      for (const subscription of subscriptions) {
        try {
          const result = await pushService.send(
            {
              endpoint: subscription.endpoint,
              expirationTime: subscription.expiresAt?.getTime() ?? null,
              keys: { p256dh: subscription.p256dh, auth: subscription.auth },
            },
            input.data,
          );
          if (result.kind === "sent") sent += 1;
          if (result.kind === "expired") {
            expired += 1;
            await mobileRepository.deletePushSubscription(
              context.workspaceId,
              subscription.endpoint,
            );
          }
        } catch (error) {
          failed += 1;
          app.log.warn(
            { errorName: error instanceof Error ? error.name : "UnknownError" },
            "Web Push delivery failed",
          );
        }
      }
      return { sent, expired, failed, total: subscriptions.length };
    },
  );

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
      createJobOptions(run.id),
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
      createJobOptions(created.batch.jobRunId),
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
    const resourceId = resourceIdSchema.safeParse(request.params.id);
    if (!resourceId.success) {
      return reply.code(400).send({
        code: "INVALID_RESOURCE_ID",
        message: "资源 ID 必须是 UUID",
        correlationId: request.id,
      });
    }
    const found = await catalogRepository.findImport(resourceId.data, context.workspaceId);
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
      const resourceId = resourceIdSchema.safeParse(request.params.id);
      if (!resourceId.success) {
        return reply.code(400).send({
          code: "INVALID_RESOURCE_ID",
          message: "资源 ID 必须是 UUID",
          correlationId: request.id,
        });
      }
      const found = await catalogRepository.findImport(resourceId.data, context.workspaceId);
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
      const resourceId = resourceIdSchema.safeParse(request.params.id);
      if (!resourceId.success) {
        return reply.code(400).send({
          code: "INVALID_RESOURCE_ID",
          message: "资源 ID 必须是 UUID",
          correlationId: request.id,
        });
      }
      const found = await catalogRepository.findImport(resourceId.data, context.workspaceId);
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
    const normalizedTerm = normalizeLocalContentRiskTerm(input.data.term);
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
    if (created.limitReached) {
      return reply.code(409).send({
        code: "CONTENT_RULE_LIMIT_REACHED",
        message: "当前 workspace 的启用规则已达到上限",
        correlationId: request.id,
      });
    }
    if (created.duplicate) {
      return reply.code(409).send({
        code: "DUPLICATE_CONTENT_RULE",
        message: "当前 workspace 已存在归一化后的相同规则",
        correlationId: request.id,
      });
    }
    return reply.code(201).send(created.rule!);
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
      const result = scanLocalContentRisk(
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
    const resourceId = resourceIdSchema.safeParse(request.params.id);
    if (!resourceId.success) {
      return reply.code(400).send({
        code: "INVALID_RESOURCE_ID",
        message: "资源 ID 必须是 UUID",
        correlationId: request.id,
      });
    }
    const job = await repository.find(resourceId.data, context.workspaceId);
    if (!job) {
      return reply.code(404).send({
        code: "JOB_NOT_FOUND",
        message: "未找到任务",
        correlationId: request.id,
      });
    }
    return {
      id: job.id,
      type: job.type,
      status: job.status,
      totalItems: job.totalItems,
      processedItems: job.processedItems,
      currentStep: job.currentStep,
      cancellationRequestedAt: job.cancellationRequestedAt,
      createdAt: job.createdAt,
      updatedAt: job.updatedAt,
      lastCheckpoint: job.lastCheckpoint
        ? {
            sequence: job.lastCheckpoint.sequence,
            step: job.lastCheckpoint.step,
            cursor: job.lastCheckpoint.cursor,
            createdAt: job.lastCheckpoint.createdAt,
          }
        : null,
    };
  });

  app.post<{ Params: { id: string } }>("/api/jobs/:id/cancel", async (request, reply) => {
    const context = getAuthContext(request);
    const resourceId = resourceIdSchema.safeParse(request.params.id);
    if (!resourceId.success) {
      return reply.code(400).send({
        code: "INVALID_RESOURCE_ID",
        message: "资源 ID 必须是 UUID",
        correlationId: request.id,
      });
    }
    const result = await repository.requestCancellation(resourceId.data, {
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
    clearInterval(sessionCleanupTimer);
    await queue.close();
    await catalogQueue.close();
    await connection.quit();
    await catalogConnection.quit();
    await sql.end();
  });

  return app;
}
