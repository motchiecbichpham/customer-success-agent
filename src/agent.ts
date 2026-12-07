import type { LLM } from "./llm/llm";
import type { VectorStore } from "./rag/vectorStore";
import type { CRM } from "./integrations/crm/crm";
import type { Notifier } from "./integrations/notifier";
import type { ReviewQueue } from "./stores/reviewQueue";
import type { KnowledgeGapStore } from "./stores/knowledgeGaps";
import type { DraftReply, Ticket, TicketOutcome } from "./types";
import { MAX_TICKET_CHARS, TICKET_DEADLINE_MS } from "./config/settings";
import { errorMessage } from "./utils/errors";
import { Deadline } from "./utils/retry";
import { redactSecrets, secretsFlag } from "./security/secrets";
import { detectInjection, injectionFlag } from "./security/injection";
import { applySafetyNet } from "./rules/keywordRules";
import { reviewNote, type NoteLanguage } from "./messages";

import { qualifyTicket } from "./steps/qualify";
import { chooseTeam } from "./steps/route";
import { findAlerts } from "./steps/alert";
import { draftReply } from "./steps/draftReply";
import { reviewReasons, toReview } from "./steps/humanReview";
import { recordKnowledgeGap } from "./steps/knowledgeGaps";

export interface AgentDeps {
  llm: LLM;

  fallbackLlm?: LLM;
  store: VectorStore;
  crm: CRM;
  notifier: Notifier;
  reviewQueue: ReviewQueue;
  gaps: KnowledgeGapStore;

  noteLanguage?: NoteLanguage;
}

export async function handleTicket(rawTicket: Ticket, deps: AgentDeps): Promise<TicketOutcome> {
  const errors: string[] = [];
  const securityFlags: string[] = [];

  const subject = redactSecrets(rawTicket.subject);
  const body = redactSecrets(rawTicket.body);
  const ticket: Ticket = { ...rawTicket, subject: subject.text, body: body.text };
  const secretKinds = [...new Set([...subject.found, ...body.found])];
  if (secretKinds.length) securityFlags.push(secretsFlag(secretKinds));

  const injection = detectInjection(`${ticket.subject}\n${ticket.body}`);
  if (injection.length) securityFlags.push(injectionFlag(injection));

  const deadline = new Deadline(TICKET_DEADLINE_MS);
  if (ticket.body.length > MAX_TICKET_CHARS) {
    errors.push(`ticket too long: only the first ${MAX_TICKET_CHARS} characters were read`);
  }
  const customer = await deps.crm.getCustomer(ticket.customerId).catch((e) => {
    errors.push(`customer lookup: ${errorMessage(e)}`);
    return undefined;
  });

  const qualified = await qualifyTicket(deps.llm, ticket, { fallback: deps.fallbackLlm, deadline });
  if (qualified.error) errors.push(qualified.error);
  const { qualification, flag } = applySafetyNet(qualified.qualification, ticket);
  if (flag) securityFlags.push(flag);

  const team = chooseTeam(qualification);
  await deps.crm.updateTicket(ticket.id, team, qualification).catch((e) => errors.push(`update ticket: ${errorMessage(e)}`));

  const alerts = findAlerts(ticket, customer, qualification);
  for (const alert of alerts) {
    await deps.notifier.send(alert).catch((e) => errors.push(`alert: ${errorMessage(e)}`));
  }

  let reply: DraftReply | null = null;
  try {
    reply = await draftReply(deps.llm, deps.store, ticket, qualification, { deadline });
  } catch (e) {
    errors.push(`reply: ${errorMessage(e)}`);
    if (deps.fallbackLlm) {
      reply = await draftReply(deps.fallbackLlm, deps.store, ticket, qualification).catch(() => null);
    }
  }
  securityFlags.push(...(reply?.warnings ?? []));

  try {
    recordKnowledgeGap(deps.gaps, deps.crm.name, ticket, qualification, reply);
  } catch (e) {
    errors.push(`knowledge gap: ${errorMessage(e)}`);
  }

  const reasons = reviewReasons(qualification, customer, reply, errors.length > 0, securityFlags);
  let status: TicketOutcome["status"] = "waiting_for_human";
  if (reasons.length === 0 && reply) {
    try {
      await deps.crm.postReply(ticket.id, reply.text);
      status = "sent";
    } catch (e) {
      errors.push(`send: ${errorMessage(e)}`);
      reasons.push("sending failed");
    }
  }
  if (status === "waiting_for_human") {
    deps.reviewQueue.add(toReview(deps.crm.name, ticket, reasons, reply));
    const note = reviewNote(deps.noteLanguage ?? "fr", reasons, reply);
    await deps.crm.postInternalNote(ticket.id, note).catch((e) => errors.push(`note: ${errorMessage(e)}`));
  }

  return { ticketId: ticket.id, qualification, team, alerts, reply, status, reviewReasons: reasons, securityFlags, errors };
}
