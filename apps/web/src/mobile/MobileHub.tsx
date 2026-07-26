import { useCallback, useEffect, useState } from "react";
import { createPushSubscription, readShareDraft, type ShareDraft } from "./pwa.js";

type InboxKind = "buyer_message" | "sourcing_lead";

interface InboxItem {
  id: string;
  contentText: string;
  sourceApp: string | null;
  kind: InboxKind;
  createdAt: string;
}

interface MobileHubProps {
  apiBaseUrl: string;
  workspaceId: string;
}

function useOnlineStatus() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return online;
}

export function OfflineNotice() {
  const online = useOnlineStatus();
  if (online) return null;
  return (
    <div className="offline-banner" data-testid="offline-banner" role="status">
      当前处于离线状态。可查看已加载界面，但提交、登录和同步需要恢复私有网络连接。
    </div>
  );
}

export function MobileHub({ apiBaseUrl, workspaceId }: MobileHubProps) {
  const online = useOnlineStatus();
  const [items, setItems] = useState<InboxItem[]>([]);
  const [contentText, setContentText] = useState("");
  const [sourceApp, setSourceApp] = useState("");
  const [kind, setKind] = useState<InboxKind | "">("");
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [inboxMessage, setInboxMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [pushPublicKey, setPushPublicKey] = useState<string | null>(null);
  const [pushStatus, setPushStatus] = useState("正在检查推送能力…");
  const [pushBusy, setPushBusy] = useState(false);

  const apiRequest = useCallback(
    (path: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      headers.set("x-workspace-id", workspaceId);
      return fetch(`${apiBaseUrl}${path}`, { ...init, headers, credentials: "include" });
    },
    [apiBaseUrl, workspaceId],
  );

  const loadInbox = useCallback(async () => {
    const response = await apiRequest("/api/mobile-inbox");
    if (!response.ok) throw new Error("无法读取移动收件箱");
    const body = (await response.json()) as { items: InboxItem[] };
    setItems(body.items);
  }, [apiRequest]);

  useEffect(() => {
    const load = async () => {
      try {
        await loadInbox();
        const response = await apiRequest("/api/mobile/config");
        const body = (await response.json()) as {
          push?: { enabled?: boolean; publicKey?: string };
        };
        if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
          setPushStatus("当前浏览器不支持 Web Push，其余功能可正常使用。");
        } else if (!body.push?.enabled || !body.push.publicKey) {
          setPushStatus("服务器未配置 VAPID，推送暂不可用，其余功能不受影响。");
        } else {
          setPushPublicKey(body.push.publicKey);
          const permission =
            "Notification" in window ? Notification.permission : ("unsupported" as const);
          setPushStatus(
            permission === "granted"
              ? "通知权限已允许，可订阅或发送测试通知。"
              : permission === "denied"
                ? "通知权限已被拒绝；可继续使用收件箱。"
                : "推送可用，需由你主动授权。",
          );
        }
      } catch (cause) {
        setInboxMessage(cause instanceof Error ? cause.message : "移动功能加载失败");
      }
    };
    void load();
  }, [apiRequest, loadInbox]);

  useEffect(() => {
    const targetId = new URL(window.location.href).searchParams.get("share_target");
    if (!targetId) return;
    const sessionKey = `xianyu.share-draft.${targetId}`;
    const restoreDraft = async () => {
      let draft: ShareDraft | undefined;
      const cached = window.sessionStorage.getItem(sessionKey);
      if (cached) {
        try {
          draft = JSON.parse(cached) as ShareDraft;
        } catch {
          window.sessionStorage.removeItem(sessionKey);
        }
      }
      draft ??= await readShareDraft(targetId);
      if (!draft) {
        setInboxMessage("未能读取分享内容，请返回原应用后重新分享。");
        return;
      }
      window.sessionStorage.setItem(sessionKey, JSON.stringify(draft));
      setIdempotencyKey(draft.id);
      setContentText(draft.contentText);
      setSourceApp(draft.sourceApp);
      setKind("");
      setInboxMessage("已接收分享草稿。请检查内容并明确选择用途，确认后才会保存。");
      document.querySelector("#mobile-inbox")?.scrollIntoView({ behavior: "smooth" });
    };
    void restoreDraft();
  }, []);

  const saveInboxItem = async () => {
    if (!contentText.trim() || !kind || !online) return;
    setSaving(true);
    setInboxMessage(null);
    try {
      const response = await apiRequest("/api/mobile-inbox", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          idempotencyKey,
          contentText,
          ...(sourceApp.trim() ? { sourceApp: sourceApp.trim() } : {}),
          kind,
        }),
      });
      const body = (await response.json()) as { duplicate?: boolean; message?: string };
      if (!response.ok) throw new Error(body.message ?? "收件箱保存失败");
      setInboxMessage(body.duplicate ? "该分享已保存过，没有重复创建。" : "已保存到移动收件箱。");
      const currentTargetId = new URL(window.location.href).searchParams.get("share_target");
      if (currentTargetId) {
        window.sessionStorage.removeItem(`xianyu.share-draft.${currentTargetId}`);
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("share_target");
        window.history.replaceState(
          {},
          "",
          `${cleanUrl.pathname}${cleanUrl.search}${cleanUrl.hash}`,
        );
      }
      setContentText("");
      setSourceApp("");
      setKind("");
      setIdempotencyKey(crypto.randomUUID());
      await loadInbox();
    } catch (cause) {
      setInboxMessage(cause instanceof Error ? cause.message : "收件箱保存失败");
    } finally {
      setSaving(false);
    }
  };

  const enablePush = async () => {
    if (!pushPublicKey || !("Notification" in window)) return;
    setPushBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setPushStatus("通知权限未授予；收件箱和其他功能仍可使用。");
        return;
      }
      const subscription = await createPushSubscription(pushPublicKey);
      const response = await apiRequest("/api/mobile/push/subscriptions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(subscription.toJSON()),
      });
      if (!response.ok) throw new Error("推送订阅保存失败");
      setPushStatus("推送已订阅。通知点击后会打开对应的同源视图。");
    } catch (cause) {
      setPushStatus(cause instanceof Error ? cause.message : "推送订阅失败");
    } finally {
      setPushBusy(false);
    }
  };

  const sendTestPush = async () => {
    setPushBusy(true);
    try {
      const response = await apiRequest("/api/mobile/push/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          title: "经营工作台",
          body: "移动推送通道测试成功",
          url: "/?view=inbox#mobile-inbox",
        }),
      });
      const body = (await response.json()) as { sent?: number; message?: string };
      if (!response.ok) throw new Error(body.message ?? "测试通知发送失败");
      setPushStatus(`服务端已向 ${body.sent ?? 0} 个有效订阅发送测试通知。`);
    } catch (cause) {
      setPushStatus(cause instanceof Error ? cause.message : "测试通知发送失败");
    } finally {
      setPushBusy(false);
    }
  };

  return (
    <section className="mobile-panel" id="mobile-inbox" aria-labelledby="mobile-inbox-heading">
      <div className="mobile-heading">
        <div>
          <p className="section-label">MOBILE / PRIVATE PWA</p>
          <h2 id="mobile-inbox-heading">移动收件箱</h2>
        </div>
        <p>分享文本仅作为不可信草稿接收。系统不会读取来源应用，也不会自动判断用途。</p>
      </div>

      <div className="share-confirmation">
        <label>
          分享内容
          <textarea
            data-testid="shared-content"
            maxLength={20_000}
            rows={5}
            value={contentText}
            onChange={(event) => setContentText(event.target.value)}
          />
        </label>
        <label>
          来源应用（可选，需人工填写）
          <input
            maxLength={120}
            value={sourceApp}
            onChange={(event) => setSourceApp(event.target.value)}
          />
        </label>
        <fieldset>
          <legend>确认用途（必选，不自动猜测）</legend>
          <label>
            <input
              checked={kind === "buyer_message"}
              name="inbox-kind"
              type="radio"
              value="buyer_message"
              onChange={() => setKind("buyer_message")}
            />
            买家消息
          </label>
          <label>
            <input
              checked={kind === "sourcing_lead"}
              name="inbox-kind"
              type="radio"
              value="sourcing_lead"
              onChange={() => setKind("sourcing_lead")}
            />
            选品线索
          </label>
        </fieldset>
        <button
          className="primary"
          disabled={!contentText.trim() || !kind || saving || !online}
          onClick={() => void saveInboxItem()}
        >
          {saving ? "保存中…" : "确认并保存"}
        </button>
      </div>
      {inboxMessage && (
        <p className="mobile-message" aria-live="polite">
          {inboxMessage}
        </p>
      )}

      <div className="push-card">
        <div>
          <h3>设备通知</h3>
          <p>{pushStatus}</p>
        </div>
        <div className="push-actions">
          <button
            className="secondary"
            disabled={!pushPublicKey || pushBusy}
            onClick={() => void enablePush()}
          >
            启用推送
          </button>
          <button
            className="secondary"
            disabled={!pushPublicKey || pushBusy}
            onClick={() => void sendTestPush()}
          >
            发送测试通知
          </button>
        </div>
      </div>

      <div className="inbox-list" aria-label="移动收件箱记录">
        {items.length === 0 && <p>收件箱暂无记录。</p>}
        {items.map((item) => (
          <article key={item.id}>
            <div>
              <span>{item.kind === "buyer_message" ? "买家消息" : "选品线索"}</span>
              <time dateTime={item.createdAt}>{new Date(item.createdAt).toLocaleString()}</time>
            </div>
            <p>{item.contentText}</p>
            {item.sourceApp && <small>来源应用：{item.sourceApp}</small>}
          </article>
        ))}
      </div>
    </section>
  );
}
