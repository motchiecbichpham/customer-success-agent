import type { AgentDeps } from "../agent";
import type { Env } from "../config/env";
import { createLLM } from "../llm/factory";
import { createVectorStore } from "../rag/factory";
import { ConsoleAndSlackNotifier } from "../integrations/notifier";
import { ReviewQueue } from "../stores/reviewQueue";
import { KnowledgeGapStore } from "../stores/knowledgeGaps";

export function createSharedDeps(env: Env): Omit<AgentDeps, "crm"> {
  const { llm, fallbackLlm } = createLLM(env);
  return {
    llm,
    fallbackLlm,
    store: createVectorStore(env),
    notifier: new ConsoleAndSlackNotifier(env.SLACK_WEBHOOK_URL),
    reviewQueue: new ReviewQueue(),
    gaps: new KnowledgeGapStore(),
    noteLanguage: env.NOTE_LANGUAGE,
  };
}
