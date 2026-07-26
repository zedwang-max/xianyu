import webPush, { WebPushError, type PushSubscription } from "web-push";
import type { AppConfig } from "@xianyu/config";

export interface PushPayload {
  title: string;
  body: string;
  url: string;
}

export type SendPushNotification = (
  subscription: PushSubscription,
  payload: string,
  options: {
    vapidDetails: { subject: string; publicKey: string; privateKey: string };
    TTL: number;
  },
) => Promise<unknown>;

export class WebPushService {
  readonly publicKey: string | undefined;
  private readonly vapidDetails:
    { subject: string; publicKey: string; privateKey: string } | undefined;
  private readonly sendNotification: SendPushNotification;

  constructor(
    config: AppConfig,
    sendNotification: SendPushNotification = webPush.sendNotification,
  ) {
    this.sendNotification = sendNotification;
    if (config.VAPID_PUBLIC_KEY && config.VAPID_PRIVATE_KEY && config.VAPID_SUBJECT) {
      this.publicKey = config.VAPID_PUBLIC_KEY;
      this.vapidDetails = {
        subject: config.VAPID_SUBJECT,
        publicKey: config.VAPID_PUBLIC_KEY,
        privateKey: config.VAPID_PRIVATE_KEY,
      };
    }
  }

  get enabled() {
    return this.vapidDetails !== undefined;
  }

  async send(subscription: PushSubscription, payload: PushPayload) {
    if (!this.vapidDetails) return { kind: "disabled" as const };
    try {
      await this.sendNotification(subscription, JSON.stringify(payload), {
        vapidDetails: this.vapidDetails,
        TTL: 60,
      });
      return { kind: "sent" as const };
    } catch (error) {
      if (error instanceof WebPushError && [404, 410].includes(error.statusCode)) {
        return { kind: "expired" as const };
      }
      throw error;
    }
  }
}
