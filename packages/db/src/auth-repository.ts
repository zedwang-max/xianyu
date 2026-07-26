import { and, eq, gt, isNotNull, isNull, lte, or, sql } from "drizzle-orm";
import type { Database } from "./client.js";
import { createDefaultContentRuleRows } from "./content-risk-repository.js";
import {
  authSessions,
  contentRules,
  registrationInvites,
  users,
  workspaceMemberships,
  workspaces,
} from "./schema/index.js";

export interface AuthenticatedWorkspaceContext {
  userId: string;
  workspaceId: string;
  role: string;
  sessionId: string;
}

export type AuthenticationResult =
  | { kind: "authenticated"; context: AuthenticatedWorkspaceContext }
  | { kind: "invalid_session" }
  | { kind: "forbidden_workspace" };

interface NewCredentialUser {
  userId: string;
  loginName: string;
  passwordHash: string;
  displayName: string;
}

export class AuthRepository {
  constructor(private readonly db: Database) {}

  async authenticate(tokenHash: string, workspaceId: string): Promise<AuthenticationResult> {
    const [session] = await this.db
      .select({
        sessionId: authSessions.id,
        userId: authSessions.userId,
      })
      .from(authSessions)
      .innerJoin(users, eq(users.id, authSessions.userId))
      .where(
        and(
          eq(authSessions.tokenHash, tokenHash),
          gt(authSessions.expiresAt, new Date()),
          isNull(authSessions.revokedAt),
          isNull(users.disabledAt),
        ),
      )
      .limit(1);
    if (!session) return { kind: "invalid_session" };

    const [membership] = await this.db
      .select({ role: workspaceMemberships.role })
      .from(workspaceMemberships)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMemberships.workspaceId))
      .where(
        and(
          eq(workspaceMemberships.userId, session.userId),
          eq(workspaceMemberships.workspaceId, workspaceId),
          eq(workspaces.status, "ACTIVE"),
        ),
      )
      .limit(1);
    if (!membership) return { kind: "forbidden_workspace" };

    return {
      kind: "authenticated",
      context: {
        userId: session.userId,
        workspaceId,
        role: membership.role,
        sessionId: session.sessionId,
      },
    };
  }

  async findCredential(loginName: string) {
    const [credential] = await this.db
      .select({
        userId: users.id,
        passwordHash: users.passwordHash,
      })
      .from(users)
      .where(and(eq(users.loginName, loginName), isNull(users.disabledAt)))
      .limit(1);
    if (!credential?.passwordHash) return undefined;
    return { userId: credential.userId, passwordHash: credential.passwordHash };
  }

  async listUserWorkspaces(userId: string) {
    return this.db
      .select({
        id: workspaces.id,
        name: workspaces.name,
        role: workspaceMemberships.role,
      })
      .from(workspaceMemberships)
      .innerJoin(workspaces, eq(workspaces.id, workspaceMemberships.workspaceId))
      .where(and(eq(workspaceMemberships.userId, userId), eq(workspaces.status, "ACTIVE")));
  }

  async createSession(input: { userId: string; tokenHash: string; expiresAt: Date }) {
    const [session] = await this.db.insert(authSessions).values(input).returning({
      id: authSessions.id,
      expiresAt: authSessions.expiresAt,
    });
    return session!;
  }

  async revokeSession(tokenHash: string) {
    const [session] = await this.db
      .update(authSessions)
      .set({ revokedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(authSessions.tokenHash, tokenHash), isNull(authSessions.revokedAt)))
      .returning({ id: authSessions.id });
    return session !== undefined;
  }

  async cleanupExpiredSessions(now = new Date()) {
    const deleted = await this.db
      .delete(authSessions)
      .where(or(lte(authSessions.expiresAt, now), isNotNull(authSessions.revokedAt)))
      .returning({ id: authSessions.id });
    return deleted.length;
  }

  async createInvitation(input: {
    workspaceId: string;
    createdByUserId: string;
    codeHash: string;
    role: "ADMIN" | "MEMBER";
    expiresAt: Date;
  }) {
    const [invite] = await this.db.insert(registrationInvites).values(input).returning({
      id: registrationInvites.id,
      expiresAt: registrationInvites.expiresAt,
      role: registrationInvites.role,
    });
    return invite!;
  }

  async registerWithInvite(input: NewCredentialUser & { codeHash: string }) {
    return this.db.transaction(async (tx) => {
      const now = new Date();
      const [invite] = await tx
        .update(registrationInvites)
        .set({ usedAt: now, updatedAt: now })
        .where(
          and(
            eq(registrationInvites.codeHash, input.codeHash),
            isNull(registrationInvites.usedAt),
            gt(registrationInvites.expiresAt, now),
          ),
        )
        .returning({
          workspaceId: registrationInvites.workspaceId,
          role: registrationInvites.role,
        });
      if (!invite) return { kind: "invalid_invite" as const };

      await tx.insert(users).values({
        id: input.userId,
        loginName: input.loginName,
        passwordHash: input.passwordHash,
        displayName: input.displayName,
      });
      await tx.insert(workspaceMemberships).values({
        workspaceId: invite.workspaceId,
        userId: input.userId,
        role: invite.role,
      });
      await tx
        .update(registrationInvites)
        .set({ usedByUserId: input.userId })
        .where(eq(registrationInvites.codeHash, input.codeHash));
      const [workspace] = await tx
        .select({ id: workspaces.id, name: workspaces.name })
        .from(workspaces)
        .where(eq(workspaces.id, invite.workspaceId))
        .limit(1);
      return {
        kind: "registered" as const,
        workspace: { ...workspace!, role: invite.role },
      };
    });
  }

  async registerBootstrap(
    input: NewCredentialUser & { workspaceId: string; workspaceName: string },
  ) {
    return this.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(879307)`);
      const [existing] = await tx
        .select({ id: users.id })
        .from(users)
        .where(isNotNull(users.loginName))
        .limit(1);
      if (existing) return { kind: "unavailable" as const };

      await tx.insert(users).values({
        id: input.userId,
        loginName: input.loginName,
        passwordHash: input.passwordHash,
        displayName: input.displayName,
      });
      await tx.insert(workspaces).values({
        id: input.workspaceId,
        name: input.workspaceName,
        ownerUserId: input.userId,
      });
      await tx.insert(workspaceMemberships).values({
        workspaceId: input.workspaceId,
        userId: input.userId,
        role: "OWNER",
      });
      await tx
        .insert(contentRules)
        .values(createDefaultContentRuleRows(input.workspaceId))
        .onConflictDoNothing({
          target: [contentRules.workspaceId, contentRules.seedKey],
        });
      return {
        kind: "registered" as const,
        workspace: { id: input.workspaceId, name: input.workspaceName, role: "OWNER" },
      };
    });
  }
}
