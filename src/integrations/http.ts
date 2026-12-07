import type { z } from "zod";
import { HTTP_ATTEMPTS, HTTP_MAX_RETRY_AFTER_MS } from "../config/constants";
import { HTTP_TIMEOUT_MS } from "../config/settings";
import { NonRetryableError } from "../utils/errors";
import { sleep } from "../utils/retry";
import { redactSecrets } from "../security/secrets";

export type FetchFn = typeof fetch;

export interface RequestOptions {
  method?: string;
  headers: Record<string, string>;
  body?: unknown;
  timeoutMs?: number;
  attempts?: number;
}

export async function requestJson(fetchFn: FetchFn, url: string, options: RequestOptions): Promise<unknown>;
export async function requestJson<S extends z.ZodType>(fetchFn: FetchFn, url: string, options: RequestOptions & { schema: S }): Promise<z.infer<S>>;
export async function requestJson(fetchFn: FetchFn, url: string, options: RequestOptions & { schema?: z.ZodType }): Promise<unknown> {
  const method = options.method ?? "GET";
  const attempts = options.attempts ?? HTTP_ATTEMPTS;
  const safeToRepeat = method === "GET";

  for (let attempt = 1; ; attempt++) {
    const last = attempt >= attempts;
    let response: Response;
    try {
      response = await fetchFn(url, {
        method,
        headers: { "Content-Type": "application/json", ...options.headers },
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(options.timeoutMs ?? HTTP_TIMEOUT_MS),
      });
    } catch (error) {
      const why = (error as Error).name === "TimeoutError" ? "timed out" : (error as Error).message;
      if (last || !safeToRepeat) throw new Error(redactSecrets(`${method} ${url} → ${why}`).text);
      await sleep(backoff(attempt));
      continue;
    }

    if (response.ok) {
      const text = await response.text();
      const data: unknown = text ? JSON.parse(text) : {};
      if (!options.schema) return data;
      const parsed = options.schema.safeParse(data);
      if (!parsed.success) {
        const where = parsed.error.issues.slice(0, 3).map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`).join("; ");
        throw new NonRetryableError(redactSecrets(`${method} ${url} → unexpected response (${where})`).text);
      }
      return parsed.data;
    }

    const retryable = response.status === 429 || (safeToRepeat && (response.status === 408 || response.status >= 500));
    const detail = (await response.text()).slice(0, 300);
    const message = redactSecrets(`${method} ${url} → ${response.status} ${detail}`).text;
    if (last || !retryable) throw retryable ? new Error(message) : new NonRetryableError(message);
    await sleep(retryAfterMs(response) ?? backoff(attempt));
  }
}

function backoff(attempt: number) {
  return 500 * 2 ** (attempt - 1) * (0.5 + Math.random());
}

function retryAfterMs(response: Response): number | undefined {
  const value = response.headers.get("retry-after");
  if (!value) return undefined;
  const seconds = Number(value);
  const ms = Number.isFinite(seconds) ? seconds * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.min(Math.max(ms, 0), HTTP_MAX_RETRY_AFTER_MS) : undefined;
}
