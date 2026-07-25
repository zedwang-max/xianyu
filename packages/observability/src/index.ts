import pino, { type LoggerOptions } from "pino";

const redactedPaths = [
  "req.headers.authorization",
  "req.headers.cookie",
  "password",
  "cookie",
  "cookies",
  "token",
  "accessToken",
  "refreshToken",
  "apiKey",
  "secret",
];

export function createLogger(level = "info") {
  const options: LoggerOptions = {
    level,
    redact: { paths: redactedPaths, censor: "[REDACTED]" },
  };
  return pino(options);
}
