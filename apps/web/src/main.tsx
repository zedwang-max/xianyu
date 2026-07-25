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

function App() {
  const [health, setHealth] = useState<Health | null>(null);
  const [error, setError] = useState<string | null>(null);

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
