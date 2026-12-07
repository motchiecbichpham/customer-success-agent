import { AT_RISK_HEALTH_SCORE } from "../config/constants";
import type { Customer, Qualification, Ticket } from "../types";

export function findAlerts(ticket: Ticket, customer: Customer | undefined, q: Qualification): string[] {
  const alerts: string[] = [];
  const who = customer ? `${customer.name} (${customer.id})` : ticket.customerId;

  if (customer?.tier === "vip" && (q.priority === "urgent" || q.priority === "high" || q.sentiment === "negative")) {
    alerts.push(`VIP customer ${who} needs attention — ticket ${ticket.id}: "${ticket.subject}"`);
  }

  const lowHealth = customer !== undefined && customer.healthScore < AT_RISK_HEALTH_SCORE;
  const wantsToLeave = q.sensitiveAction === "contract_change" || q.sensitiveAction === "account_deletion";
  if ((lowHealth && q.sentiment === "negative") || wantsToLeave) {
    alerts.push(`Churn risk: ${who} — ticket ${ticket.id} (health ${customer?.healthScore ?? "?"}, ${q.sentiment})`);
  }
  return alerts;
}
