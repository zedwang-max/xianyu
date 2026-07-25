import { StrictMode, useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { apiBaseUrl } from "./env";
import "./styles.css";

type Check = "ok" | "error" | "disabled";
interface Health {
  status: "ok" | "degraded" | "error";
  service: string;
  timestamp: string;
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

const workspaceId = "local-workspace";

function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [catalogImport, setCatalogImport] = useState<CatalogImport | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  useEffect(() => {
    const load = async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/health/ready`);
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
    if (!catalogImport || ["COMPLETED", "FAILED", "CANCELLED"].includes(catalogImport.status)) {
      return;
    }
    const load = async () => {
      try {
        const response = await fetch(`${apiBaseUrl}/api/imports/catalog/${catalogImport.id}`, {
          headers: { "x-workspace-id": workspaceId },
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
  }, [catalogImport]);

  const upload = async () => {
    if (!file) return;
    setUploading(true);
    setImportError(null);
    try {
      const response = await fetch(`${apiBaseUrl}/api/imports/catalog`, {
        method: "POST",
        headers: {
          "content-type": "text/csv",
          "x-workspace-id": workspaceId,
          "x-file-name": encodeURIComponent(file.name),
        },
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
    const response = await fetch(`${apiBaseUrl}/api/imports/catalog/${catalogImport.id}/cancel`, {
      method: "POST",
      headers: { "x-workspace-id": workspaceId },
    });
    if (!response.ok) {
      setImportError("取消请求失败");
      return;
    }
    setCatalogImport({ ...catalogImport, status: "CANCELLATION_REQUESTED" });
  };

  const downloadErrors = async () => {
    if (!catalogImport) return;
    const response = await fetch(
      `${apiBaseUrl}/api/imports/catalog/${catalogImport.id}/errors.csv`,
      { headers: { "x-workspace-id": workspaceId } },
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

  const progress = catalogImport
    ? Math.round((catalogImport.processedRows / Math.max(catalogImport.totalRows, 1)) * 100)
    : 0;

  return (
    <main className="shell">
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
        {error && <p className="error">{error}</p>}
      </section>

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
