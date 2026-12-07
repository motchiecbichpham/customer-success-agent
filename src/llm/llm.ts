import type { Qualification, SearchResult, Ticket } from "../types";

export interface CallOptions {
  signal?: AbortSignal;
}

export interface LLM {
  qualify(ticket: Ticket, options?: CallOptions): Promise<unknown>;

  writeReply(ticket: Ticket, q: Qualification, docs: SearchResult[], options?: CallOptions): Promise<{ text: string; answered: boolean }>;
}

export class UnusableOutputError extends Error {}
