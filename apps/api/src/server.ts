import { loadConfig } from "@xianyu/config";
import { buildApp } from "./app.js";

const config = loadConfig();
const app = buildApp(config);

const close = async (signal: string) => {
  app.log.info({ signal }, "Shutting down API");
  await app.close();
  process.exit(0);
};

process.on("SIGINT", () => void close("SIGINT"));
process.on("SIGTERM", () => void close("SIGTERM"));

try {
  await app.listen({ host: config.API_HOST, port: config.API_PORT });
} catch (error) {
  app.log.fatal({ error }, "Failed to start API");
  process.exit(1);
}
