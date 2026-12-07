import type { KnowledgeGapStore } from "../stores/knowledgeGaps";
import type { DraftReply, Qualification, Ticket } from "../types";

export function recordKnowledgeGap(store: KnowledgeGapStore, source: string, ticket: Ticket, q: Qualification, reply: DraftReply | null) {
  if (reply && !reply.answered) store.record(source, ticket, q);
}
