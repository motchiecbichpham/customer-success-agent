import { MIN_CONFIDENCE, REFUND_TEAM, ROUTING, TRIAGE_TEAM } from "../config/constants";
import type { Qualification } from "../types";

export function chooseTeam(q: Qualification): string {
  if (q.confidence < MIN_CONFIDENCE) return TRIAGE_TEAM;
  if (q.sensitiveAction === "refund") return REFUND_TEAM;
  return ROUTING[q.category];
}
