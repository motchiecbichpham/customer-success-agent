import { z } from "zod";

export interface Ticket {
  id: string;
  customerId: string;
  subject: string;
  body: string;
}

export interface Customer {
  id: string;
  name: string;
  tier: "vip" | "standard";

  healthScore: number;
}

export const QualificationSchema = z.object({
  category: z.enum(["billing", "technical", "account", "feature_request", "other"]),
  priority: z.enum(["low", "normal", "high", "urgent"]),
  language: z.enum(["fr", "en", "other"]),
  sentiment: z.enum(["positive", "neutral", "negative"]),

  sensitiveAction: z.enum(["none", "refund", "account_deletion", "contract_change"]),

  confidence: z.number().min(0).max(1),
});
export type Qualification = z.infer<typeof QualificationSchema>;

export interface Chunk {
  id: string;
  file: string;
  text: string;
  embedding: number[];
}

export interface SearchResult {
  chunk: Chunk;
  score: number;
}

export interface DraftReply {
  text: string;
  sources: string[];
  answered: boolean;
  warnings?: string[];
}

export interface TicketOutcome {
  ticketId: string;
  qualification: Qualification;
  team: string;
  alerts: string[];
  reply: DraftReply | null;

  status: "sent" | "waiting_for_human";
  reviewReasons: string[];
  securityFlags: string[];
  errors: string[];
}
