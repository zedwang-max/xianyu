import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

const pushMocks = vi.hoisted(() => ({
  sendNotification: vi.fn(async () => ({})),
}));

import { buildApp } from "../../apps/api/src/app.js";
import { hashPassword } from "../../apps/api/src/auth.js";
import { loadConfig } from "../../packages/config/src/index.js";
import { createDatabase } from "../../packages/db/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for mobile PWA integration tests");
if (!redisUrl) throw new Error("REDIS_URL is required for mobile PWA integration tests");

const database = createDatabase(databaseUrl, 4);
const workspaceId = randomUUID();
const otherWorkspaceId = randomUUID();
const ownerId = randomUUID();
const otherOwnerId = randomUUID();
const loginName = `mobile.${randomUUID()}`;
const otherLoginName = `mobile.other.${randomUUID()}`;
const password = ["mobile", "password", "is", "long"].join("-");
const app = buildApp(
  loadConfig({
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    BUILD_COMMIT: `mobile-pwa-${randomUUID()}`,
    LOG_LEVEL: "error",
  }),
);
const pushApp = buildApp(
  loadConfig({
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    BUILD_COMMIT: `mobile-push-${randomUUID()}`,
    LOG_LEVEL: "error",
    VAPID_PUBLIC_KEY: "B".repeat(65),
    VAPID_PRIVATE_KEY: "A".repeat(32),
    VAPID_SUBJECT: "mailto:operator@example.test",
  }),
  { sendPushNotification: pushMocks.sendNotification },
);

function cookieFrom(response: { headers: Record<string, unknown> }): string {
  const header = response.headers["set-cookie"];
  if (typeof header !== "string") throw new Error("Expected a Set-Cookie response header");
  return header.split(";")[0]!;
}

async function login(userLoginName: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { loginName: userLoginName, password },
  });
  expect(response.statusCode).toBe(200);
  return cookieFrom(response);
}

describe("mobile PWA persistence and API integration", () => {
  beforeAll(async () => {
    const passwordHash = await hashPassword(password);
    await database.sql`
      insert into users (id, login_name, password_hash, display_name)
      values
        (${ownerId}, ${loginName}, ${passwordHash}, 'Mobile owner'),
        (${otherOwnerId}, ${otherLoginName}, ${passwordHash}, 'Other mobile owner')
    `;
    await database.sql`
      insert into workspaces (id, name, owner_user_id)
      values
        (${workspaceId}, 'Mobile workspace', ${ownerId}),
        (${otherWorkspaceId}, 'Other mobile workspace', ${otherOwnerId})
    `;
    await database.sql`
      insert into workspace_memberships (workspace_id, user_id, role)
      values
        (${workspaceId}, ${ownerId}, 'OWNER'),
        (${otherWorkspaceId}, ${otherOwnerId}, 'OWNER')
    `;
  });

  afterAll(async () => {
    await app.close();
    await pushApp.close();
    await database.sql`
      delete from mobile_inbox_items
      where workspace_id in (${workspaceId}, ${otherWorkspaceId})
    `;
    await database.sql`
      delete from web_push_subscriptions
      where workspace_id in (${workspaceId}, ${otherWorkspaceId})
    `;
    await database.sql`
      delete from auth_sessions
      where user_id in (${ownerId}, ${otherOwnerId})
    `;
    await database.sql`
      delete from workspace_memberships
      where workspace_id in (${workspaceId}, ${otherWorkspaceId})
    `;
    await database.sql`delete from workspaces where id in (${workspaceId}, ${otherWorkspaceId})`;
    await database.sql`delete from users where id in (${ownerId}, ${otherOwnerId})`;
    await database.sql.end();
  });

  it("requires explicit kind and creates one workspace-scoped record for idempotent retries", async () => {
    const cookie = await login(loginName);
    const idempotencyKey = randomUUID();
    const payload = {
      idempotencyKey,
      contentText: '<img src=x onerror="window.__unsafe=true">请人工确认',
      sourceApp: "Android share sheet",
      kind: "buyer_message",
    };

    const missingKind = await app.inject({
      method: "POST",
      url: "/api/mobile-inbox",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload: { ...payload, kind: undefined },
    });
    expect(missingKind.statusCode).toBe(400);

    const first = await app.inject({
      method: "POST",
      url: "/api/mobile-inbox",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload,
    });
    expect(first.statusCode).toBe(201);
    expect(first.json()).toEqual(
      expect.objectContaining({ duplicate: false, kind: "buyer_message" }),
    );

    const replay = await app.inject({
      method: "POST",
      url: "/api/mobile-inbox",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload,
    });
    expect(replay.statusCode).toBe(200);
    expect(replay.json()).toEqual(expect.objectContaining({ duplicate: true }));

    const rows = await database.sql`
      select content_text, source_app, kind
      from mobile_inbox_items
      where workspace_id = ${workspaceId} and idempotency_key = ${idempotencyKey}
    `;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(
      expect.objectContaining({
        content_text: payload.contentText,
        source_app: payload.sourceApp,
        kind: payload.kind,
      }),
    );
  });

  it("does not expose inbox records across trusted workspace boundaries", async () => {
    const otherCookie = await login(otherLoginName);
    const list = await app.inject({
      method: "GET",
      url: "/api/mobile-inbox",
      headers: { cookie: otherCookie, "x-workspace-id": otherWorkspaceId },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ items: [] });

    const forged = await app.inject({
      method: "GET",
      url: "/api/mobile-inbox",
      headers: { cookie: otherCookie, "x-workspace-id": workspaceId },
    });
    expect(forged.statusCode).toBe(403);
  });

  it("degrades push cleanly without VAPID configuration and rejects partial configuration", async () => {
    const cookie = await login(loginName);
    const config = await app.inject({
      method: "GET",
      url: "/api/mobile/config",
      headers: { cookie, "x-workspace-id": workspaceId },
    });
    expect(config.statusCode).toBe(200);
    expect(config.json()).toEqual({ push: { enabled: false } });

    const send = await app.inject({
      method: "POST",
      url: "/api/mobile/push/send",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload: { title: "Test", body: "Test body", url: "/?view=inbox" },
    });
    expect(send.statusCode).toBe(503);
    expect(send.json()).toEqual(expect.objectContaining({ code: "PUSH_NOT_CONFIGURED" }));

    expect(() => loadConfig({ VAPID_PUBLIC_KEY: "a".repeat(65) })).toThrow();
  });

  it("persists a browser subscription and triggers a same-origin notification payload", async () => {
    pushMocks.sendNotification.mockClear();
    const cookie = await login(loginName);
    const endpoint = `https://push.example.test/${randomUUID()}`;
    const subscribe = await pushApp.inject({
      method: "POST",
      url: "/api/mobile/push/subscriptions",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload: {
        endpoint,
        expirationTime: null,
        keys: { p256dh: "p".repeat(65), auth: "a".repeat(24) },
      },
    });
    expect(subscribe.statusCode).toBe(204);

    const invalidTarget = await pushApp.inject({
      method: "POST",
      url: "/api/mobile/push/send",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload: { title: "Test", body: "Body", url: "https://outside.example.test/" },
    });
    expect(invalidTarget.statusCode).toBe(400);

    const send = await pushApp.inject({
      method: "POST",
      url: "/api/mobile/push/send",
      headers: { cookie, "x-workspace-id": workspaceId },
      payload: { title: "经营工作台", body: "新收件箱记录", url: "/?view=inbox#mobile-inbox" },
    });
    expect(send.statusCode).toBe(200);
    expect(send.json()).toEqual({ sent: 1, expired: 0, failed: 0, total: 1 });
    expect(pushMocks.sendNotification).toHaveBeenCalledOnce();
    expect(pushMocks.sendNotification.mock.calls[0]?.[1]).toContain(
      '"url":"/?view=inbox#mobile-inbox"',
    );
  });
});
