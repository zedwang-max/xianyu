import { StrictMode, useEffect, useState, type FormEvent } from "react";
import { createRoot } from "react-dom/client";
import { apiBaseUrl, buildCommit } from "./env.js";
import { MobileHub, OfflineNotice } from "./mobile/MobileHub.js";
import { registerPwa } from "./mobile/pwa.js";
import "./styles.css";

void registerPwa();

type Check = "ok" | "error" | "disabled";
interface Health {
  status: "ok" | "degraded" | "error";
  service: string;
  timestamp: string;
  build: { commit: string };
  checks?: Record<string, Check>;
}

interface CatalogImport {
  id: string;
  jobRunId: string;
  workspaceId: string;
  filename: string;
  fileHash: string;
  status: "PENDING" | "RUNNING" | "CANCELLATION_REQUESTED" | "CANCELLED" | "COMPLETED" | "FAILED";
  totalRows: number;
  processedRows: number;
  successCount: number;
  failureCount: number;
  duplicate?: boolean;
}

interface ContentRule {
  id: string;
  term: string;
  severity: "WARN" | "BLOCK";
  category: string;
  suggestion: string | null;
  enabled: boolean;
  builtIn?: boolean;
  sourceId?: string | null;
}

interface ContentRiskScan {
  id: string;
  contentHash: string;
  blocked: boolean;
  blockCount: number;
  warningCount: number;
  truncated: boolean;
  matches: Array<{
    ruleId: string;
    term: string;
    severity: "WARN" | "BLOCK";
    category: string;
    suggestion: string | null;
    matchMode: "EXACT" | "HOMOPHONE";
    start: number;
    end: number;
    matchedText: string;
  }>;
}

interface AuthSession {
  user: { id: string };
  workspace: { id: string; role: string };
  workspaces: Array<{ id: string; name: string; role: string }>;
}

interface LoginResponse {
  user: { id: string };
  workspaces: Array<{ id: string; name: string; role: string }>;
  expiresAt: string;
}

const authHeaders = (workspaceId: string, extra: Record<string, string> = {}) => ({
  ...extra,
  "x-workspace-id": workspaceId,
});

const apiFetch = (input: RequestInfo | URL, init: RequestInit = {}) => {
  return fetch(input, { ...init, credentials: "include" });
};

function App() {
  const [workspaceId, setWorkspaceId] = useState(
    () => window.localStorage.getItem("xianyu.workspaceId") ?? "",
  );
  const [authSession, setAuthSession] = useState<AuthSession | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [loginName, setLoginName] = useState("");
  const [password, setPassword] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);
  const [loggingIn, setLoggingIn] = useState(false);
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [catalogImport, setCatalogImport] = useState<CatalogImport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [contentRules, setContentRules] = useState<ContentRule[]>([]);
  const [ruleTerm, setRuleTerm] = useState("");
  const [ruleSeverity, setRuleSeverity] = useState<"WARN" | "BLOCK">("BLOCK");
  const [ruleCategory, setRuleCategory] = useState("自定义");
  const [ruleSuggestion, setRuleSuggestion] = useState("");
  const [scanText, setScanText] = useState("");
  const [scanResult, setScanResult] = useState<ContentRiskScan | null>(null);
  const [riskError, setRiskError] = useState<string | null>(null);
  const [riskBusy, setRiskBusy] = useState(false);

  useEffect(() => {
    const restoreSession = async () => {
      if (!workspaceId) {
        setAuthLoading(false);
        return;
      }
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/auth/session`, {
          headers: authHeaders(workspaceId),
        });
        if (!response.ok) {
          setAuthSession(null);
          return;
        }
        setAuthSession((await response.json()) as AuthSession);
      } catch {
        setAuthSession(null);
      } finally {
        setAuthLoading(false);
      }
    };
    void restoreSession();
  }, [workspaceId]);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await apiFetch(`${apiBaseUrl}/health/ready`);
        const body = (await response.json()) as Health;
        setHealth(body);
        setError(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : "无法连接 API");
      }
    };
    void load();
    const timer = window.setInterval(() => void load(), 10_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!authSession || !workspaceId) return;
    const loadRules = async () => {
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/content-rules`, {
          headers: authHeaders(workspaceId),
        });
        const body = (await response.json()) as { rules?: ContentRule[]; message?: string };
        if (!response.ok) throw new Error(body.message ?? "无法读取内容规则");
        setContentRules(body.rules ?? []);
      } catch (cause) {
        setRiskError(cause instanceof Error ? cause.message : "无法读取内容规则");
      }
    };
    void loadRules();
  }, [authSession, workspaceId]);

  useEffect(() => {
    if (!catalogImport || ["COMPLETED", "FAILED", "CANCELLED"].includes(catalogImport.status)) {
      return;
    }
    const load = async () => {
      try {
        const response = await apiFetch(`${apiBaseUrl}/api/imports/catalog/${catalogImport.id}`, {
          headers: authHeaders(workspaceId),
        });
        const body = (await response.json()) as CatalogImport | { message?: string };
        if (!response.ok) throw new Error("message" in body ? body.message : "无法读取导入进度");
        setCatalogImport(body as CatalogImport);
      } catch (cause) {
        setImportError(cause instanceof Error ? cause.message : "无法读取导入进度");
      }
    };
    const timer = window.setInterval(() => void load(), 1000);
    return () => window.clearInterval(timer);
  }, [catalogImport, workspaceId]);

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setImportError(null);
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/imports/catalog`, {
        method: "POST",
        headers: authHeaders(workspaceId, {
          "content-type": "text/csv",
          "x-file-name": encodeURIComponent(file.name),
        }),
        body: file,
      });
      const body = (await response.json()) as CatalogImport | { message?: string };
      if (!response.ok) throw new Error("message" in body ? body.message : "CSV 上传失败");
      setCatalogImport(body as CatalogImport);
    } catch (cause) {
      setImportError(cause instanceof Error ? cause.message : "CSV 上传失败");
    } finally {
      setUploading(false);
    }
  };

  const cancel = async () => {
    if (!catalogImport) return;
    const response = await apiFetch(
      `${apiBaseUrl}/api/imports/catalog/${catalogImport.id}/cancel`,
      {
        method: "POST",
        headers: authHeaders(workspaceId),
      },
    );
    if (!response.ok) {
      setImportError("取消请求失败");
      return;
    }
    setCatalogImport({ ...catalogImport, status: "CANCELLATION_REQUESTED" });
  };

  const downloadErrors = async () => {
    if (!catalogImport) return;
    const response = await apiFetch(
      `${apiBaseUrl}/api/imports/catalog/${catalogImport.id}/errors.csv`,
      { headers: authHeaders(workspaceId) },
    );
    if (!response.ok) {
      setImportError("错误报告下载失败");
      return;
    }
    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `catalog-import-${catalogImport.id}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const createContentRule = async () => {
    setRiskBusy(true);
    setRiskError(null);
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/content-rules`, {
        method: "POST",
        headers: authHeaders(workspaceId, {
          "content-type": "application/json",
        }),
        body: JSON.stringify({
          term: ruleTerm,
          severity: ruleSeverity,
          category: ruleCategory,
          ...(ruleSuggestion.trim() ? { suggestion: ruleSuggestion } : {}),
        }),
      });
      const body = (await response.json()) as ContentRule | { message?: string };
      if (!response.ok) throw new Error("message" in body ? body.message : "规则创建失败");
      setContentRules((current) => [body as ContentRule, ...current]);
      setRuleTerm("");
      setRuleSuggestion("");
    } catch (cause) {
      setRiskError(cause instanceof Error ? cause.message : "规则创建失败");
    } finally {
      setRiskBusy(false);
    }
  };

  const disableContentRule = async (ruleId: string) => {
    const response = await apiFetch(`${apiBaseUrl}/api/content-rules/${ruleId}/disable`, {
      method: "POST",
      headers: authHeaders(workspaceId),
    });
    if (!response.ok) {
      setRiskError("停用规则失败");
      return;
    }
    setContentRules((current) =>
      current.map((rule) => (rule.id === ruleId ? { ...rule, enabled: false } : rule)),
    );
  };

  const scanContent = async () => {
    setRiskBusy(true);
    setRiskError(null);
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/content-risk/scan`, {
        method: "POST",
        headers: authHeaders(workspaceId, {
          "content-type": "application/json",
        }),
        body: JSON.stringify({ text: scanText }),
      });
      const body = (await response.json()) as ContentRiskScan | { message?: string };
      if (!response.ok) throw new Error("message" in body ? body.message : "内容检测失败");
      setScanResult(body as ContentRiskScan);
    } catch (cause) {
      setRiskError(cause instanceof Error ? cause.message : "内容检测失败");
    } finally {
      setRiskBusy(false);
    }
  };

  const login = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setLoggingIn(true);
    setLoginError(null);
    try {
      const response = await apiFetch(`${apiBaseUrl}/api/auth/login`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loginName, password }),
      });
      const body = (await response.json()) as LoginResponse | { message?: string };
      if (!response.ok) {
        throw new Error("message" in body ? body.message : "登录失败");
      }
      const loginResponse = body as LoginResponse;
      const selectedWorkspace = loginResponse.workspaces[0];
      if (!selectedWorkspace) throw new Error("该账号没有可用 workspace");
      window.localStorage.setItem("xianyu.workspaceId", selectedWorkspace.id);
      window.localStorage.removeItem("xianyu.sessionToken");
      setWorkspaceId(selectedWorkspace.id);
      setAuthSession({
        user: loginResponse.user,
        workspace: { id: selectedWorkspace.id, role: selectedWorkspace.role },
        workspaces: loginResponse.workspaces,
      });
      setPassword("");
    } catch (cause) {
      setLoginError(cause instanceof Error ? cause.message : "登录失败");
    } finally {
      setLoggingIn(false);
    }
  };

  const logout = async () => {
    await apiFetch(`${apiBaseUrl}/api/auth/logout`, { method: "POST" });
    window.localStorage.removeItem("xianyu.workspaceId");
    window.localStorage.removeItem("xianyu.sessionToken");
    setWorkspaceId("");
    setAuthSession(null);
  };

  const progress = catalogImport
    ? Math.round((catalogImport.processedRows / Math.max(catalogImport.totalRows, 1)) * 100)
    : 0;

  if (authLoading) {
    return (
      <main className="auth-shell">
        <OfflineNotice />
        正在恢复登录会话…
      </main>
    );
  }

  if (!authSession) {
    return (
      <main className="auth-shell">
        <OfflineNotice />
        <section className="login-card" aria-labelledby="login-heading">
          <p className="eyebrow">SELLER WORKBENCH / INVITATION ONLY</p>
          <h1 id="login-heading">登录经营工作台</h1>
          <p>
            仅限已通过邀请码注册的成员。会话保存在 httpOnly Cookie，不在浏览器脚本中保存 token。
          </p>
          <form onSubmit={(event) => void login(event)}>
            <label>
              登录名
              <input
                name="loginName"
                autoComplete="username"
                minLength={3}
                maxLength={64}
                required
                value={loginName}
                onChange={(event) => setLoginName(event.target.value)}
              />
            </label>
            <label>
              密码
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                minLength={12}
                maxLength={128}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </label>
            <button className="primary" disabled={loggingIn} type="submit">
              {loggingIn ? "登录中…" : "登录"}
            </button>
          </form>
          {loginError && <p className="error">{loginError}</p>}
        </section>
      </main>
    );
  }

  return (
    <main className="shell">
      <OfflineNotice />
      <header className="hero">
        <p className="eyebrow">SELLER OPERATIONS / FOUNDATION</p>
        <h1>
          把商品经营整理好，
          <br />
          把平台操作留给本人确认。
        </h1>
        <p className="intro">
          当前版本只搭建安全地基：商品资料、草稿、合规检查、库存和可恢复任务。 不接管账号，不保存
          Cookie，不调用私有接口。
        </p>
        <div className="auth-bar">
          <span>
            Workspace：
            {authSession.workspaces.find((item) => item.id === workspaceId)?.name ?? workspaceId}
          </span>
          <button className="secondary" onClick={() => void logout()}>
            退出登录
          </button>
        </div>
      </header>

      <section className="status-panel" aria-labelledby="status-heading">
        <div>
          <p className="section-label">SYSTEM STATUS</p>
          <h2 id="status-heading">本地服务状态</h2>
        </div>
        <span className={`overall ${health?.status ?? "error"}`}>
          {error ? "离线" : health?.status === "ok" ? "全部就绪" : "部分未就绪"}
        </span>
        <div className="checks">
          {Object.entries(health?.checks ?? { api: error ? "error" : "ok" }).map(
            ([name, value]) => (
              <article className="check" key={name}>
                <span className={`dot ${value}`} />
                <strong>{name}</strong>
                <small>{value === "ok" ? "运行正常" : "等待服务"}</small>
              </article>
            ),
          )}
        </div>
        <p className="build-identity" id="build-identity">
          Web {buildCommit} · API {health?.build.commit ?? "unavailable"}
        </p>
        {error && <p className="error">{error}</p>}
      </section>

      <MobileHub apiBaseUrl={apiBaseUrl} workspaceId={workspaceId} />

      <section className="import-panel" aria-labelledby="import-heading">
        <div className="import-heading">
          <div>
            <p className="section-label">CATALOG / CSV</p>
            <h2 id="import-heading">导入商品表</h2>
          </div>
          <p>UTF-8 CSV，最大 5 MB。相同 workspace 内重复文件不会重复创建商品。</p>
        </div>
        <div className="upload-row">
          <label className="file-picker">
            <span>{file?.name ?? "选择 CSV 文件"}</span>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(event) => setFile(event.target.files?.[0] ?? null)}
            />
          </label>
          <button className="primary" disabled={!file || uploading} onClick={() => void upload()}>
            {uploading ? "上传中…" : "开始导入"}
          </button>
        </div>
        {catalogImport && (
          <div className="import-progress" aria-live="polite">
            <div className="progress-summary">
              <div>
                <strong>{catalogImport.filename}</strong>
                <small>
                  {catalogImport.duplicate ? "已识别为重复文件 · " : ""}
                  状态：{catalogImport.status}
                </small>
              </div>
              <b>{progress}%</b>
            </div>
            <progress max={100} value={progress} aria-label="导入进度" />
            <div className="import-counts">
              <span>已处理 {catalogImport.processedRows}</span>
              <span className="success">成功 {catalogImport.successCount}</span>
              <span className="failure">失败 {catalogImport.failureCount}</span>
            </div>
            <div className="import-actions">
              {!["COMPLETED", "FAILED", "CANCELLED", "CANCELLATION_REQUESTED"].includes(
                catalogImport.status,
              ) && (
                <button className="secondary" onClick={() => void cancel()}>
                  取消导入
                </button>
              )}
              {catalogImport.failureCount > 0 && (
                <button className="secondary" onClick={() => void downloadErrors()}>
                  下载逐行错误报告
                </button>
              )}
            </div>
          </div>
        )}
        {importError && <p className="error">{importError}</p>}
      </section>

      <section className="risk-panel" aria-labelledby="risk-heading">
        <div className="risk-heading">
          <div>
            <p className="section-label">CONTENT / SAFETY GATE</p>
            <h2 id="risk-heading">违禁词与敏感词检测</h2>
          </div>
          <p>
            这里只执行当前 workspace
            明确配置的规则，不代表完整或实时的闲鱼官方规则。检测结果是发布和回复草稿的安全提示。
          </p>
        </div>

        <div className="rule-form">
          <label>
            规则词
            <input
              value={ruleTerm}
              maxLength={64}
              onChange={(event) => setRuleTerm(event.target.value)}
            />
          </label>
          <label>
            级别
            <select
              value={ruleSeverity}
              onChange={(event) => setRuleSeverity(event.target.value as "WARN" | "BLOCK")}
            >
              <option value="BLOCK">阻断</option>
              <option value="WARN">警告</option>
            </select>
          </label>
          <label>
            分类
            <input
              value={ruleCategory}
              maxLength={64}
              onChange={(event) => setRuleCategory(event.target.value)}
            />
          </label>
          <label>
            修改建议
            <input
              value={ruleSuggestion}
              maxLength={200}
              onChange={(event) => setRuleSuggestion(event.target.value)}
            />
          </label>
          <button
            className="primary"
            disabled={riskBusy || ruleTerm.trim().length < 2 || !ruleCategory.trim()}
            onClick={() => void createContentRule()}
          >
            添加规则
          </button>
        </div>

        <div className="rule-list" aria-label="内容规则">
          {contentRules.length === 0 && <p>尚未配置规则。</p>}
          {contentRules.map((rule) => (
            <article className={rule.enabled ? "" : "disabled"} key={rule.id}>
              <span className={`severity ${rule.severity.toLowerCase()}`}>{rule.severity}</span>
              <strong>{rule.term}</strong>
              <small>{rule.category}</small>
              {rule.builtIn && <small>内置规则 · {rule.sourceId ?? "来源见合规文档"}</small>}
              <span>{rule.suggestion || "未填写修改建议"}</span>
              {rule.enabled && !rule.builtIn ? (
                <button className="secondary" onClick={() => void disableContentRule(rule.id)}>
                  停用
                </button>
              ) : rule.builtIn ? (
                <em>内置启用</em>
              ) : (
                <em>已停用</em>
              )}
            </article>
          ))}
        </div>

        <label className="scan-input">
          待检测文本
          <textarea
            value={scanText}
            maxLength={10_000}
            rows={6}
            onChange={(event) => setScanText(event.target.value)}
          />
        </label>
        <div className="scan-actions">
          <small>{scanText.length} / 10000</small>
          <button
            className="primary"
            disabled={riskBusy || scanText.length === 0}
            onClick={() => void scanContent()}
          >
            检测内容风险
          </button>
        </div>

        {scanResult && (
          <div
            className={`scan-result ${scanResult.blocked ? "blocked" : "clear"}`}
            aria-live="polite"
          >
            <strong>
              {scanResult.blocked
                ? `存在 ${scanResult.blockCount} 个阻断项`
                : scanResult.warningCount > 0
                  ? `存在 ${scanResult.warningCount} 个警告`
                  : "未命中已配置规则"}
            </strong>
            {scanResult.matches.map((match, index) => (
              <article key={`${match.ruleId}-${match.start}-${index}`}>
                <span className={`severity ${match.severity.toLowerCase()}`}>{match.severity}</span>
                <b>{match.matchedText}</b>
                <span>{match.category}</span>
                <small>
                  {match.matchMode === "HOMOPHONE" ? "同音疑似规避 · " : ""}
                  {match.suggestion || "请人工复核上下文"}
                </small>
              </article>
            ))}
            {scanResult.truncated && <p>命中过多，仅显示前 200 项。</p>}
          </div>
        )}
        {riskError && <p className="error">{riskError}</p>}
      </section>

      <section className="principles">
        <article>
          <span>01</span>
          <h3>默认拒绝</h3>
          <p>没有经过验证的官方权限，就不存在平台写操作。</p>
        </article>
        <article>
          <span>02</span>
          <h3>人工确认</h3>
          <p>发布、改价、回复、发货和退款都需绑定具体内容审批。</p>
        </article>
        <article>
          <span>03</span>
          <h3>任务可恢复</h3>
          <p>后台任务把状态和 checkpoint 写入数据库，不依赖单次进程存活。</p>
        </article>
      </section>
    </main>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
