import { getEnv } from "../config/env";

type Level = "debug" | "info" | "warn" | "error";
const ORDER: Record<Level | "silent", number> = { debug: 10, info: 20, warn: 30, error: 40, silent: 99 };

let threshold: number | undefined;

function emit(level: Level, message: string) {
  threshold ??= ORDER[getEnv().LOG_LEVEL];
  if (ORDER[level] < threshold) return;
  const line = `[${level}] ${message}`;
  if (level === "warn" || level === "error") console.error(line);
  else console.log(line);
}

export const log = {
  debug: (message: string) => emit("debug", message),
  info: (message: string) => emit("info", message),
  warn: (message: string) => emit("warn", message),
  error: (message: string) => emit("error", message),
};
