import { test } from "node:test";
import assert from "node:assert/strict";
import { qualifyTicket } from "../src/steps/qualify";
import { FALLBACK_QUALIFICATION } from "../src/config/constants";
import { chooseTeam } from "../src/steps/route";
import { findAlerts } from "../src/steps/alert";
import { reviewReasons } from "../src/steps/humanReview";
import { KeywordRulesLLM } from "../src/llm/keywordRulesLlm";
import { TRIAGE_TEAM } from "../src/config/constants";
import type { LLM } from "../src/llm/llm";
import type { Customer, Qualification, Ticket } from "../src/types";

const ticket: Ticket = { id: "T1", customerId: "C1", subject: "Facture en double", body: "Je veux un remboursement, c'est inacceptable" };
const q: Qualification = { ...FALLBACK_QUALIFICATION, category: "billing", priority: "normal", sentiment: "neutral", confidence: 0.9 };
const vip: Customer = { id: "C1", name: "Big Co", tier: "vip", healthScore: 90 };
const fragile: Customer = { id: "C1", name: "Small Co", tier: "standard", healthScore: 20 };

test("1. qualify: reads category, sentiment and sensitive action", async () => {
  const { qualification } = await qualifyTicket(new KeywordRulesLLM(), ticket);
  assert.equal(qualification.category, "billing");
  assert.equal(qualification.sentiment, "negative");
  assert.equal(qualification.sensitiveAction, "refund");
  assert.equal(qualification.language, "fr");
});

test("1. qualify: invalid LLM output -> retried, then safe fallback (no crash)", async () => {
  let calls = 0;
  const brokenLlm = { qualify: async () => { calls++; return { category: "pizza" }; } } as unknown as LLM;
  const { qualification, error } = await qualifyTicket(brokenLlm, ticket);
  assert.equal(calls, 3);
  assert.deepEqual(qualification, FALLBACK_QUALIFICATION);
  assert.ok(error);
});

test("2. route: by category, or to human triage when the LLM is unsure", () => {
  assert.equal(chooseTeam(q), "Finance");
  assert.equal(chooseTeam({ ...q, confidence: 0.3 }), TRIAGE_TEAM);
  assert.equal(chooseTeam({ ...q, sensitiveAction: "refund" }), "Refunds");
});

test("3. alert: VIP with an urgent ticket", () => {
  assert.equal(findAlerts(ticket, vip, q).length, 0);
  assert.match(findAlerts(ticket, vip, { ...q, priority: "urgent" })[0], /VIP/);
});

test("3. alert: unhappy customer with a low health score is a churn risk", () => {
  assert.match(findAlerts(ticket, fragile, { ...q, sentiment: "negative" })[0], /Churn risk/);
});

test("5. human review: needed for refunds, VIPs and missing answers", () => {
  const goodReply = { text: "Hello", sources: ["a.md#1"], answered: true };
  assert.deepEqual(reviewReasons(q, fragile, goodReply, false), []);
  assert.ok(reviewReasons({ ...q, sensitiveAction: "refund" }, fragile, goodReply, false).length > 0);
  assert.ok(reviewReasons(q, vip, goodReply, false).includes("VIP customer"));
  assert.ok(reviewReasons(q, fragile, { text: "", sources: [], answered: false }, false).length > 0);
});
