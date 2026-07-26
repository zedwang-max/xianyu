import { and, desc, eq } from "drizzle-orm";
import type { Database } from "./client.js";
import { mobileInboxItems, webPushSubscriptions } from "./schema/index.js";

export type MobileInboxKind = "buyer_message" | "sourcing_lead";

export class MobileRepository {
  constructor(private readonly db: Database) {}

  async createInboxItem(input: {
    workspaceId: string;
    idempotencyKey: string;
    contentText: string;
    sourceApp?: string;
    kind: MobileInboxKind;
  }) {
    const [created] = await this.db
      .insert(mobileInboxItems)
      .values({
        ...input,
        sourceApp: input.sourceApp || null,
      })
      .onConflictDoNothing({
        target: [mobileInboxItems.workspaceId, mobileInboxItems.idempotencyKey],
      })
      .returning();
    if (created) return { item: created, duplicate: false };

    const [existing] = await this.db
      .select()
      .from(mobileInboxItems)
      .where(
        and(
          eq(mobileInboxItems.workspaceId, input.workspaceId),
          eq(mobileInboxItems.idempotencyKey, input.idempotencyKey),
        ),
      )
      .limit(1);
    if (!existing) throw new Error("Mobile inbox idempotency conflict could not be resolved");
    return { item: existing, duplicate: true };
  }

  async listInboxItems(workspaceId: string, limit = 100) {
    return this.db
      .select()
      .from(mobileInboxItems)
      .where(eq(mobileInboxItems.workspaceId, workspaceId))
      .orderBy(desc(mobileInboxItems.createdAt))
      .limit(limit);
  }

  async upsertPushSubscription(input: {
    workspaceId: string;
    userId: string;
    endpoint: string;
    p256dh: string;
    auth: string;
    expiresAt?: Date;
  }) {
    const [subscription] = await this.db
      .insert(webPushSubscriptions)
      .values({
        ...input,
        expiresAt: input.expiresAt || null,
      })
      .onConflictDoUpdate({
        target: [webPushSubscriptions.workspaceId, webPushSubscriptions.endpoint],
        set: {
          userId: input.userId,
          p256dh: input.p256dh,
          auth: input.auth,
          expiresAt: input.expiresAt || null,
          updatedAt: new Date(),
        },
      })
      .returning();
    if (!subscription) throw new Error("Push subscription upsert did not return a row");
    return subscription;
  }

  async deletePushSubscription(workspaceId: string, endpoint: string) {
    return this.db
      .delete(webPushSubscriptions)
      .where(
        and(
          eq(webPushSubscriptions.workspaceId, workspaceId),
          eq(webPushSubscriptions.endpoint, endpoint),
        ),
      )
      .returning({ id: webPushSubscriptions.id });
  }

  async listPushSubscriptions(workspaceId: string) {
    return this.db
      .select()
      .from(webPushSubscriptions)
      .where(eq(webPushSubscriptions.workspaceId, workspaceId));
  }
}
