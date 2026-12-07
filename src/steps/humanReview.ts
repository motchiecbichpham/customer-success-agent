import type { Customer, DraftReply, Qualification, Ticket } from "../types";
import type { PendingReview } from "../stores/reviewQueue";

export function reviewReasons(
  q: Qualification,
  customer: Customer | undefined,
  reply: DraftReply | null,
  hadError: boolean,
  securityFlags: string[] = [],
): string[] {
  const reasons: string[] = [];
  for (const flag of securityFlags) reasons.push(`security: ${flag}`);
  if (q.sensitiveAction !== "none") reasons.push(`sensitive action: ${q.sensitiveAction}`);
  if (customer?.tier === "vip") reasons.push("VIP customer");
  if (q.sentiment === "negative") reasons.push("unhappy customer");
  if (!reply?.answered) reasons.push("no answer found in the documentation");
  if (hadError) reasons.push("an error happened while processing");
  return reasons;
}

export function toReview(crm: string, ticket: Ticket, reasons: string[], reply: DraftReply | null): Omit<PendingReview, "createdAt"> {
  return { crm, ticketId: ticket.id, subject: ticket.subject, reasons, draft: reply?.text ?? "", sources: reply?.sources ?? [] };
}
