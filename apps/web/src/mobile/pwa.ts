export interface ShareDraft {
  id: string;
  contentText: string;
  sourceApp: string;
  receivedAt: string;
}

function isShareDraft(value: unknown): value is ShareDraft {
  if (typeof value !== "object" || value === null) return false;
  const draft = value as Record<string, unknown>;
  return (
    typeof draft.id === "string" &&
    typeof draft.contentText === "string" &&
    typeof draft.sourceApp === "string" &&
    typeof draft.receivedAt === "string"
  );
}

export async function registerPwa() {
  if (!("serviceWorker" in navigator)) return undefined;
  try {
    return await navigator.serviceWorker.register("/sw.js", { scope: "/" });
  } catch {
    return undefined;
  }
}

export async function readShareDraft(id: string): Promise<ShareDraft | undefined> {
  if (!("serviceWorker" in navigator)) return undefined;
  const registration = await navigator.serviceWorker.ready;
  const target = navigator.serviceWorker.controller ?? registration.active;
  if (!target) return undefined;

  return new Promise((resolve) => {
    const timeout = window.setTimeout(() => {
      navigator.serviceWorker.removeEventListener("message", onMessage);
      resolve(undefined);
    }, 4_000);
    const onMessage = (event: MessageEvent<unknown>) => {
      if (typeof event.data !== "object" || event.data === null) return;
      const message = event.data as Record<string, unknown>;
      if (message.type !== "SHARE_DRAFT" || message.id !== id) return;
      window.clearTimeout(timeout);
      navigator.serviceWorker.removeEventListener("message", onMessage);
      resolve(isShareDraft(message.draft) ? message.draft : undefined);
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    target.postMessage({ type: "READ_SHARE_DRAFT", id });
  });
}

function decodeApplicationServerKey(value: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (value.length % 4)) % 4);
  const base64 = (value + padding).replace(/-/g, "+").replace(/_/g, "/");
  const bytes = Uint8Array.from(window.atob(base64), (character) => character.charCodeAt(0));
  return new Uint8Array(bytes.buffer);
}

export async function createPushSubscription(publicKey: string): Promise<PushSubscription> {
  const registration = await navigator.serviceWorker.ready;
  const current = await registration.pushManager.getSubscription();
  return (
    current ??
    registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: decodeApplicationServerKey(publicKey),
    })
  );
}
