import { errorMessage, isRetryable, NonRetryableError } from "./errors";
import { log } from "./log";

export interface RetryOptions {
  attempts?: number;
  firstDelayMs?: number;
  maxDelayMs?: number;
  shouldRetry?: (error: unknown) => boolean;
  deadline?: Deadline;
}

export async function withRetry<T>(label: string, fn: (attempt: number) => Promise<T>, options: RetryOptions = {}): Promise<T> {
  const { attempts = 3, firstDelayMs = 200, maxDelayMs = 5_000, shouldRetry = isRetryable, deadline } = options;
  let lastError: unknown;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    deadline?.check(label);
    try {
      return await fn(attempt);
    } catch (error) {
      lastError = error;
      const retry = attempt < attempts && shouldRetry(error);
      log.warn(`${label} failed (attempt ${attempt}/${attempts}${retry ? "" : ", not retrying"}): ${errorMessage(error)}`);
      if (!retry) break;
      const delay = Math.min(maxDelayMs, firstDelayMs * 2 ** (attempt - 1)) * (0.5 + Math.random());
      if (deadline && deadline.remainingMs() <= delay) break;
      await sleep(delay);
    }
  }
  throw lastError;
}

export class Deadline {
  private readonly endsAt: number;
  constructor(ms: number, private readonly name = "ticket") {
    this.endsAt = Date.now() + ms;
  }
  remainingMs() {
    return Math.max(0, this.endsAt - Date.now());
  }
  check(label: string) {
    if (this.remainingMs() === 0) throw new NonRetryableError(`${this.name} deadline reached before "${label}"`);
  }
}

export async function withTimeout<T>(label: string, ms: number, fn: (signal: AbortSignal) => Promise<T>, deadline?: Deadline): Promise<T> {
  const limit = Math.min(ms, deadline?.remainingMs() ?? ms);
  if (limit <= 0) throw new NonRetryableError(`no time left for "${label}"`);
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new NonRetryableError(`${label} timed out after ${limit} ms`));
    }, limit);
  });
  try {
    return await Promise.race([fn(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
