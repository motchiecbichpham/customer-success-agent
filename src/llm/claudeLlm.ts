import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { UnusableOutputError, type CallOptions, type LLM } from "./llm";
import { QualificationSchema, type Qualification, type SearchResult, type Ticket } from "../types";
import { MAX_TOKENS_CEILING, QUALIFY_MAX_TOKENS, REPLY_MAX_TOKENS } from "../config/constants";
import { NonRetryableError } from "../utils/errors";
import { log } from "../utils/log";
import { redactSecrets } from "../security/secrets";
import { newNonce, wrapUntrusted } from "../security/untrusted";
import { qualifySystemPrompt, replySystemPrompt, ReplySchema, ticketText } from "./prompts";

type Effort = "low" | "medium";

export interface ClaudeOptions {
  model: string;

  fallbackModel?: string;
  maxRetries: number;
  timeoutMs: number;
}

export class ClaudeLLM implements LLM {
  private client: Anthropic;

  constructor(private options: ClaudeOptions) {
    this.client = new Anthropic({ maxRetries: options.maxRetries, timeout: options.timeoutMs });
  }

  private async askJson<T extends z.ZodType>(schema: T, system: string, user: string, effort: Effort, maxTokens: number, options?: CallOptions) {
    system = redactSecrets(system).text;
    user = redactSecrets(user).text;
    const { model, fallbackModel } = this.options;
    try {
      return await this.askWithTokenBump(model, schema, system, user, effort, maxTokens, options);
    } catch (error) {
      if (!fallbackModel || !isOutage(error) || options?.signal?.aborted) throw classify(error);
      log.warn(`${model} unavailable (${(error as Error).message}), trying ${fallbackModel}`);
      try {
        return await this.askWithTokenBump(fallbackModel, schema, system, user, effort, maxTokens, options);
      } catch (fallbackError) {
        throw classify(fallbackError);
      }
    }
  }

  private async askWithTokenBump<T extends z.ZodType>(model: string, schema: T, system: string, user: string, effort: Effort, maxTokens: number, options?: CallOptions) {
    let tokens = maxTokens;
    while (true) {
      const response = await this.client.beta.messages.parse(
        {
          model,
          max_tokens: tokens,
          betas: ["server-side-fallback-2026-07-01"],
          fallbacks: "default",
          system,
          messages: [{ role: "user", content: user }],
          output_config: { effort, format: zodOutputFormat(schema) },
        },
        { signal: options?.signal },
      );
      switch (response.stop_reason) {
        case "refusal":
          throw new NonRetryableError(`Claude declined this request (${response.stop_details?.category ?? "no category"})`);
        case "model_context_window_exceeded":
          throw new NonRetryableError("ticket too large for the model's context window");
        case "max_tokens":
          if (tokens >= MAX_TOKENS_CEILING) throw new UnusableOutputError(`answer cut off at max_tokens=${tokens}`);
          tokens = Math.min(tokens * 2, MAX_TOKENS_CEILING);
          log.warn(`answer cut off, retrying with max_tokens=${tokens}`);
          continue;
      }
      if (!response.parsed_output) throw new UnusableOutputError("Claude returned no valid JSON");
      return response.parsed_output as z.infer<T>;
    }
  }

  async qualify(ticket: Ticket, options?: CallOptions) {
    const nonce = newNonce();
    return this.askJson(
      QualificationSchema,
      qualifySystemPrompt(nonce),
      ticketText(ticket, nonce),
      "low",
      QUALIFY_MAX_TOKENS,
      options,
    );
  }

  async writeReply(ticket: Ticket, q: Qualification, docs: SearchResult[], options?: CallOptions) {
    const nonce = newNonce();
    const context = docs.map((d) => wrapUntrusted("doc", nonce, d.chunk.text, { id: d.chunk.id })).join("\n");
    return this.askJson(
      ReplySchema,
      replySystemPrompt(nonce, q, context),
      ticketText(ticket, nonce),
      "medium",
      REPLY_MAX_TOKENS,
      options,
    );
  }
}

function isOutage(error: unknown): boolean {
  return (
    error instanceof Anthropic.InternalServerError ||
    error instanceof Anthropic.RateLimitError ||
    error instanceof Anthropic.APIConnectionError
  ) && !(error instanceof Anthropic.APIUserAbortError);
}

function classify(error: unknown): unknown {
  if (error instanceof Anthropic.APIError) {
    const wrapped = new NonRetryableError(`Claude API: ${error.message}`);
    wrapped.cause = error;
    return wrapped;
  }
  return error;
}
