import type { Env } from "../config/env";
import { log } from "../utils/log";
import { ClaudeCodeLLM } from "./claudeCodeLlm";
import { ClaudeLLM } from "./claudeLlm";
import { KeywordRulesLLM } from "./keywordRulesLlm";
import type { LLM } from "./llm";

export interface Engines {
  llm: LLM;

  fallbackLlm?: LLM;

  name: string;
}

export function createLLM(env: Env): Engines {
  const engine = env.LLM_ENGINE ?? (env.ANTHROPIC_API_KEY ? "api" : "rules");
  switch (engine) {
    case "claude-code":
      log.info(
        "LLM: Claude via the local Claude Code CLI, offline keyword rules as fallback",
      );
      return {
        llm: new ClaudeCodeLLM({
          bin: env.CLAUDE_CODE_BIN,
          model: env.CLAUDE_CODE_MODEL,
        }),
        fallbackLlm: new KeywordRulesLLM(),
        name: `Claude via Claude Code (${env.CLAUDE_CODE_MODEL ?? "default model"})`,
      };
    case "api":
      if (!env.ANTHROPIC_API_KEY)
        throw new Error("LLM_ENGINE=api needs ANTHROPIC_API_KEY");
      log.info("LLM: Claude API, offline keyword rules as fallback");
      return {
        llm: new ClaudeLLM({
          model: env.CLAUDE_MODEL,
          fallbackModel: env.CLAUDE_FALLBACK_MODEL,
          maxRetries: env.CLAUDE_MAX_RETRIES,
          timeoutMs: env.CLAUDE_REQUEST_TIMEOUT_MS,
        }),
        fallbackLlm: new KeywordRulesLLM(),
        name: `Claude API (${env.CLAUDE_MODEL})`,
      };
    case "rules":
      log.info(
        "LLM: offline keyword rules (set ANTHROPIC_API_KEY or LLM_ENGINE=claude-code to use Claude)",
      );
      return { llm: new KeywordRulesLLM(), name: "Keyword rules" };
  }
}
