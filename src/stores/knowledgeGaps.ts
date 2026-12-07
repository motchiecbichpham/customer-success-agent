import path from "node:path";
import { DATA_DIR } from "../config/settings";
import type { Qualification, Ticket } from "../types";
import { readJson, updateJson } from "../utils/json";

export interface KnowledgeGap {
  source: string;
  ticketId: string;
  category: Qualification["category"];
  question: string;
  at: string;
}

export class KnowledgeGapStore {
  constructor(private file = path.join(DATA_DIR, "knowledge-gaps.json")) {}

  list(): KnowledgeGap[] {
    return readJson<KnowledgeGap[]>(this.file, []);
  }

  record(source: string, ticket: Ticket, q: Qualification) {
    updateJson<KnowledgeGap[]>(this.file, [], (gaps) => [
      ...gaps.filter((g) => !(g.source === source && g.ticketId === ticket.id)),
      { source, ticketId: ticket.id, category: q.category, question: `${ticket.subject} — ${ticket.body}`, at: new Date().toISOString() },
    ]);
  }

  report(): { category: string; count: number; questions: string[] }[] {
    const groups = new Map<string, string[]>();
    for (const gap of this.list()) {
      groups.set(gap.category, [...(groups.get(gap.category) ?? []), gap.question]);
    }
    return [...groups.entries()]
      .map(([category, questions]) => ({ category, count: questions.length, questions }))
      .sort((a, b) => b.count - a.count);
  }
}
