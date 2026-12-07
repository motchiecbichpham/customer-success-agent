export class NonRetryableError extends Error {
  readonly retryable = false;
}

export function isRetryable(error: unknown): boolean {
  return !(error instanceof Error && (error as { retryable?: unknown }).retryable === false);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
