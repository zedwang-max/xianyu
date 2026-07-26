import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../apps/api/src/app.js";
import { hashOpaqueSecret, hashPassword } from "../../apps/api/src/auth.js";
import { loadConfig } from "../../packages/config/src/index.js";
import { AuthRepository, JobRunRepository, createDatabase } from "../../packages/db/src/index.js";

const databaseUrl = process.env.DATABASE_URL;
const redisUrl = process.env.REDIS_URL;
if (!databaseUrl) throw new Error("DATABASE_URL is required for auth lifecycle integration tests");
if (!redisUrl) throw new Error("REDIS_URL is required for auth lifecycle integration tests");

const database = createDatabase(databaseUrl, 4);
const authRepository = new AuthRepository(database.db);
const jobRepository = new JobRunRepository(database.db);
const ownerId = randomUUID();
const ownerLoginName = `owner.${randomUUID()}`;
const workspaceId = randomUUID();
const otherOwnerId = randomUUID();
const otherWorkspaceId = randomUUID();
const ownerPassword = ["correct", "horse", "battery", "staple"].join("-");
const createdUserIds = [ownerId, otherOwnerId];
const app = buildApp(
  loadConfig({
    DATABASE_URL: databaseUrl,
    REDIS_URL: redisUrl,
    BUILD_COMMIT: `auth-lifecycle-${randomUUID()}`,
    LOG_LEVEL: "error",
    SESSION_TTL_HOURS: "1",
  }),
);

function cookieFrom(response: { headers: Record<string, string | string[] | undefined> }) {
  const header = response.headers["set-cookie"];
  const value = Array.isArray(header) ? header[0] : header;
  if (!value) throw new Error("Expected a Set-Cookie response header");
  return value.split(";")[0]!;
}

async function loginOwner() {
  const response = await app.inject({
    method: "POST",
    url: "/api/auth/login",
    payload: { loginName: ownerLoginName, password: ownerPassword },
  });
  expect(response.statusCode).toBe(200);
  return { response, cookie: cookieFrom(response) };
}

describe("invitation-only authentication lifecycle integration", () => {
  beforeAll(async () => {
    const passwordHash = await hashPassword(ownerPassword);
    await database.sql`
      insert into users (id, login_name, password_hash, display_name)
      values
        (${ownerId}, ${ownerLoginName}, ${passwordHash}, 'Owner'),
        (${otherOwnerId}, ${`other.${randomUUID()}`}, ${passwordHash}, 'Other owner')
    `;
    await database.sql`
      insert into workspaces (id, name, owner_user_id)
      values
        (${workspaceId}, 'Authentication workspace', ${ownerId}),
        (${otherWorkspaceId}, 'Other workspace', ${otherOwnerId})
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
    await database.sql`delete from audit_events where workspace_id in (${workspaceId}, ${otherWorkspaceId})`;
    await database.sql`delete from job_runs where workspace_id in (${workspaceId}, ${otherWorkspaceId})`;
    await database.sql`delete from registration_invites where workspace_id in (${workspaceId}, ${otherWorkspaceId})`;
    await database.sql`delete from auth_sessions where user_id = any(${createdUserIds})`;
    await database.sql`
      delete from workspace_memberships
      where workspace_id in (${workspaceId}, ${otherWorkspaceId})
    `;
    await database.sql`delete from workspaces where id in (${workspaceId}, ${otherWorkspaceId})`;
    await database.sql`delete from users where id = any(${createdUserIds})`;
    await database.sql.end();
  });

  it("registers one member from a single-use invitation and rejects replay", async () => {
    const invitationCode = `invite-${randomUUID()}`;
    await authRepository.createInvitation({
      workspaceId,
      createdByUserId: ownerId,
      codeHash: hashOpaqueSecret(invitationCode),
      role: "MEMBER",
      expiresAt: new Date(Date.now() + 60_000),
    });
    const memberLoginName = `member.${randomUUID()}`;
    const registered = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        invitationCode,
        loginName: memberLoginName,
        password: ["member", "password", "is", "long"].join("-"),
        displayName: "Invited member",
      },
    });
    expect(registered.statusCode).toBe(201);
    const body = registered.json<{
      user: { id: string };
      workspaces: Array<{ id: string; role: string }>;
    }>();
    createdUserIds.push(body.user.id);
    expect(body.workspaces).toEqual([expect.objectContaining({ id: workspaceId, role: "MEMBER" })]);
    expect(registered.headers["set-cookie"]).toContain("HttpOnly");
    expect(registered.headers["set-cookie"]).toContain("SameSite=Lax");

    const session = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: {
        cookie: cookieFrom(registered),
        "x-workspace-id": workspaceId,
      },
    });
    expect(session.statusCode).toBe(200);

    const replay = await app.inject({
      method: "POST",
      url: "/api/auth/register",
      payload: {
        invitationCode,
        loginName: `replay.${randomUUID()}`,
        password: ["another", "password", "is", "long"].join("-"),
        displayName: "Replay",
      },
    });
    expect(replay.statusCode).toBe(403);
  });

  it("logs in with an httpOnly cookie, revokes logout, and cleans expired sessions", async () => {
    const { response, cookie } = await loginOwner();
    expect(response.headers["set-cookie"]).toContain("HttpOnly");
    expect(response.headers["set-cookie"]).toContain("Max-Age=3600");

    const active = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie, "x-workspace-id": workspaceId },
    });
    expect(active.statusCode).toBe(200);

    const logout = await app.inject({
      method: "POST",
      url: "/api/auth/logout",
      headers: { cookie },
    });
    expect(logout.statusCode).toBe(204);
    expect(logout.headers["set-cookie"]).toContain("Max-Age=0");
    const revoked = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie, "x-workspace-id": workspaceId },
    });
    expect(revoked.statusCode).toBe(401);

    await authRepository.createSession({
      userId: ownerId,
      tokenHash: hashOpaqueSecret(`expired-${randomUUID()}`),
      expiresAt: new Date(Date.now() - 1_000),
    });
    expect(await authRepository.cleanupExpiredSessions()).toBeGreaterThanOrEqual(2);
  });

  it("authenticates before parsing a protected body and rejects forged tenant access", async () => {
    const malformedWithoutAuth = await app.inject({
      method: "POST",
      url: "/api/content-rules",
      headers: { "content-type": "application/json", "x-workspace-id": workspaceId },
      payload: "{",
    });
    expect(malformedWithoutAuth.statusCode).toBe(401);

    const { cookie } = await loginOwner();
    const forbidden = await app.inject({
      method: "GET",
      url: "/api/auth/session",
      headers: { cookie, "x-workspace-id": otherWorkspaceId },
    });
    expect(forbidden.statusCode).toBe(403);
  });

  it("validates correlation and resource IDs and exposes only the JobRun public projection", async () => {
    const invalidCorrelation = await app.inject({
      method: "GET",
      url: "/health/live",
      headers: { "x-correlation-id": "not allowed!" },
    });
    expect(invalidCorrelation.statusCode).toBe(400);

    const { cookie } = await loginOwner();
    const invalidId = await app.inject({
      method: "GET",
      url: "/api/jobs/not-a-uuid",
      headers: { cookie, "x-workspace-id": workspaceId },
    });
    expect(invalidId.statusCode).toBe(400);

    const job = await jobRepository.create({
      id: randomUUID(),
      workspaceId,
      type: "auth-projection-test",
      totalItems: 1,
    });
    const found = await app.inject({
      method: "GET",
      url: `/api/jobs/${job.id}`,
      headers: { cookie, "x-workspace-id": workspaceId },
    });
    expect(found.statusCode).toBe(200);
    expect(Object.keys(found.json()).sort()).toEqual(
      [
        "cancellationRequestedAt",
        "createdAt",
        "currentStep",
        "id",
        "lastCheckpoint",
        "processedItems",
        "status",
        "totalItems",
        "type",
        "updatedAt",
      ].sort(),
    );
    expect(found.body).not.toContain("leaseOwner");
    expect(found.body).not.toContain("fencingToken");
  });
});
