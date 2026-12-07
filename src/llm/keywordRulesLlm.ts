import type { LLM } from "./llm";
import type { Qualification, SearchResult, Ticket } from "../types";
import { qualifyByKeywords, replyFromTopDoc } from "../rules/keywordRules";

export class KeywordRulesLLM implements LLM {
  async qualify(ticket: Ticket): Promise<Qualification> {
    return qualifyByKeywords(ticket);
  }

  async writeReply(_ticket: Ticket, q: Qualification, docs: SearchResult[]) {
    return replyFromTopDoc(q, docs);
  }
}
