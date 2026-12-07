import { z } from "zod";
import { DEFAULT_CLAUDE_MODEL } from "./constants";

const positiveInt = (fallback: number) => z.coerce.number().int().positive().default(fallback);

export const EnvSchema = z.object({
  LLM_ENGINE: z.enum(["api", "claude-code", "rules"]).optional(),
  ANTHROPIC_API_KEY: z.string().optional(),
  CLAUDE_MODEL: z.string().default(DEFAULT_CLAUDE_MODEL),
  CLAUDE_FALLBACK_MODEL: z.string().optional(),
  CLAUDE_CODE_MODEL: z.string().optional(),
  CLAUDE_CODE_BIN: z.string().default("claude"),
  CLAUDE_REQUEST_TIMEOUT_MS: positiveInt(45_000),
  CLAUDE_MAX_RETRIES: z.coerce.number().int().min(0).default(2),

  TICKET_DEADLINE_MS: positiveInt(180_000),
  QUALIFY_TIMEOUT_MS: positiveInt(60_000),
  REPLY_TIMEOUT_MS: positiveInt(120_000),
  MAX_TICKET_CHARS: positiveInt(20_000),
  HTTP_TIMEOUT_MS: positiveInt(15_000),
  MAX_TICKETS_PER_POLL: positiveInt(20),
  POLL_INTERVAL_SECONDS: positiveInt(60),

  DATA_DIR: z.string().default(".data"),
  DOCS_DIR: z.string().default("docs/knowledge-base"),
  CRM_MAPPING_FILE: z.string().default("config/crm-mapping.json"),

  SUPABASE_URL: z.url().optional(),
  SUPABASE_SERVICE_KEY: z.string().optional(),

  SLACK_WEBHOOK_URL: z.url().optional(),

  ZENDESK_SUBDOMAIN: z.string().regex(/^[a-z0-9-]+$/i, "letters, digits and dashes only").optional(),
  ZENDESK_CLIENT_ID: z.string().optional(),
  ZENDESK_CLIENT_SECRET: z.string().optional(),
  ZENDESK_OAUTH_SCOPE: z.string().optional(),
  ZENDESK_EMAIL: z.string().optional(),
  ZENDESK_API_TOKEN: z.string().optional(),
  HUBSPOT_ACCESS_TOKEN: z.string().optional(),

  NOTE_LANGUAGE: z.enum(["fr", "en"]).default("fr"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error", "silent"]).default("info"),

  EVAL_REPORT: z.string().default("evals/reports/triage-eval.md"),
  EVAL_CONCURRENCY: positiveInt(4),
});

export type Env = z.infer<typeof EnvSchema>;

export function loadEnv(source: Record<string, string | undefined> = process.env): Env {
  const set = Object.fromEntries(Object.entries(source).filter(([, v]) => v !== undefined && v.trim() !== ""));
  const parsed = EnvSchema.safeParse(set);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid environment (see .env.example):\n${problems}`);
  }
  return parsed.data;
}

let cached: Env | undefined;

export function getEnv(): Env {
  return (cached ??= loadEnv());
}
