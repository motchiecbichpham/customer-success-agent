import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { z } from "zod";
import { UnusableOutputError, type CallOptions, type LLM } from "./llm";
import { QualificationSchema, type Qualification, type SearchResult, type Ticket } from "../types";
import { NonRetryableError } from "../utils/errors";
import { redactSecrets } from "../security/secrets";
import { newNonce, wrapUntrusted } from "../security/untrusted";
import { qualifySystemPrompt, replySystemPrompt, ReplySchema, ticketText } from "./prompts";

export interface ClaudeCodeOptions {
  bin: string;

  model?: string;
}

export class ClaudeCodeLLM implements LLM {
  constructor(private options: ClaudeCodeOptions) {}

  private run<T extends z.ZodType>(schema: T, system: string, user: string, options?: CallOptions): Promise<z.infer<T>> {
    const args = [
      "-p",
      "--tools", "",
      "--strict-mcp-config",
      "--setting-sources", "",
      "--no-session-persistence",
      "--output-format", "json",
      "--system-prompt", redactSecrets(system).text,
      "--json-schema", jsonSchema(schema),
      ...(this.options.model ? ["--model", this.options.model] : []),
    ];
    return new Promise((resolve, reject) => {
      const child = spawn(this.options.bin, args, { cwd: tmpdir(), signal: options?.signal });
      let out = "";
      let err = "";
      child.stdout.on("data", (d) => (out += d));
      child.stderr.on("data", (d) => (err += d));
      child.on("error", (e) => reject((e as NodeJS.ErrnoException).code === "ENOENT" ? new NonRetryableError("claude CLI not found") : e));
      child.on("close", (code) => {
        let result: { is_error?: boolean; result?: string; structured_output?: unknown };
        try {
          result = JSON.parse(out);
        } catch {
          return reject(new UnusableOutputError(`claude exited ${code}: ${(err || out).slice(0, 300)}`));
        }
        if (result.is_error) return reject(new UnusableOutputError(`claude: ${String(result.result).slice(0, 300)}`));
        const parsed = schema.safeParse(result.structured_output);
        if (!parsed.success) return reject(new UnusableOutputError("claude returned no valid JSON"));
        resolve(parsed.data);
      });
      child.stdin.end(redactSecrets(user).text);
    });
  }

  async qualify(ticket: Ticket, options?: CallOptions): Promise<Qualification> {
    const nonce = newNonce();
    return this.run(QualificationSchema, qualifySystemPrompt(nonce), ticketText(ticket, nonce), options);
  }

  async writeReply(ticket: Ticket, q: Qualification, docs: SearchResult[], options?: CallOptions) {
    const nonce = newNonce();
    const context = docs.map((d) => wrapUntrusted("doc", nonce, d.chunk.text, { id: d.chunk.id })).join("\n");
    return this.run(ReplySchema, replySystemPrompt(nonce, q, context), ticketText(ticket, nonce), options);
  }
}

function jsonSchema(schema: z.ZodType): string {
  const { $schema: _, ...rest } = z.toJSONSchema(schema) as Record<string, unknown>;
  return JSON.stringify(rest);
}
