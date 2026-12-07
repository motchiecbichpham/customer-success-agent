import type { Qualification } from "../types";

export const REFUND_TEAM = "Refunds";
export const TRIAGE_TEAM = "Triage (humain)";

export const ROUTING: Record<Qualification["category"], string> = {
  billing: "Finance",
  technical: "Support N2",
  account: "Support N1",
  feature_request: "Product",
  other: "Support N1",
};

export const TEAMS = ["Finance", REFUND_TEAM, "Support N1", "Support N2", "Product", TRIAGE_TEAM] as const;

export const MIN_CONFIDENCE = 0.6;
export const AT_RISK_HEALTH_SCORE = 40;

export const FALLBACK_QUALIFICATION: Qualification = {
  category: "other",
  priority: "normal",
  language: "other",
  sentiment: "neutral",
  sensitiveAction: "none",
  confidence: 0,
};

export const MIN_SEARCH_SCORE = 0.2;
export const TOP_K = 3;
export const MAX_REPLY_CHARS = 4_000;

export const DEFAULT_CLAUDE_MODEL = "claude-opus-5-5";
export const LLM_OUTPUT_ATTEMPTS = 3;
export const QUALIFY_MAX_TOKENS = 4_000;
export const REPLY_MAX_TOKENS = 8_000;
export const MAX_TOKENS_CEILING = 16_000;

export const HTTP_ATTEMPTS = 3;
export const HTTP_MAX_RETRY_AFTER_MS = 30_000;
export const SLACK_TIMEOUT_MS = 5_000;

export const CRM_FAILURE_BACKOFF_MAX_POLLS = 10;
