import { LLM_OUTPUT_ATTEMPTS, MIN_SEARCH_SCORE, TOP_K } from "../config/constants";
import { REPLY_TIMEOUT_MS } from "../config/settings";
import type { LLM } from "../llm/llm";
import { embed } from "../rag/embed";
import type { VectorStore } from "../rag/vectorStore";
import type { DraftReply, Qualification, Ticket } from "../types";
import { Deadline, withRetry, withTimeout } from "../utils/retry";
import { detectInjection } from "../security/injection";
import { checkReply } from "../security/outputGuard";

export async function draftReply(
  llm: LLM,
  store: VectorStore,
  ticket: Ticket,
  q: Qualification,
  options: { deadline?: Deadline } = {},
): Promise<DraftReply> {
  const { deadline } = options;
  const question = `${ticket.subject}\n${ticket.body}`;
  const found = await withRetry("search docs", () => store.search(embed(question), TOP_K), { deadline });

  const best = found[0]?.score ?? 0;
  const candidates = found.filter((r) => r.score >= MIN_SEARCH_SCORE && r.score >= best * 0.7);

  const warnings: string[] = [];
  const relevant = candidates.filter((r) => {
    const signals = detectInjection(r.chunk.text);
    if (signals.length) warnings.push(`doc ${r.chunk.id} skipped: possible prompt injection (${signals.join(", ")})`);
    return signals.length === 0;
  });

  if (relevant.length === 0) return { text: "", sources: [], answered: false, warnings };

  const reply = await withTimeout("write reply", REPLY_TIMEOUT_MS, (signal) =>
    withRetry("write reply", () => llm.writeReply(ticket, q, relevant, { signal }), { attempts: LLM_OUTPUT_ATTEMPTS, deadline }), deadline);
  const answered = reply.answered && reply.text.trim().length > 0;
  if (answered) warnings.push(...checkReply(reply.text, relevant, question).map((p) => `reply ${p}`));
  return {
    text: reply.text,
    sources: reply.answered ? relevant.map((r) => r.chunk.id) : [],
    answered,
    warnings,
  };
}
