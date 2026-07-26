import { and, eq, gt, isNull } from "drizzle-orm";
import type { Database } from "./client.js";
import { authSessions, users, workspaceMemberships, workspaces } from "./schema/index.js";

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
}
