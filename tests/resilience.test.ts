import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { NonRetryableError } from "../src/utils/errors";
import { Deadline, withRetry, withTimeout } from "../src/utils/retry";
import { qualifyTicket } from "../src/steps/qualify";
import { FALLBACK_QUALIFICATION } from "../src/config/constants";
import { requestJson, type FetchFn } from "../src/integrations/http";
import { handleTicket, type AgentDeps } from "../src/agent";
import { KeywordRulesLLM } from "../src/llm/keywordRulesLlm";
import { FakeCRM } from "../src/integrations/crm/fakeCrm";
import { LocalVectorStore } from "../src/rag/localVectorStore";
import { indexDocs } from "../src/rag/indexer";
import { ReviewQueue } from "../src/stores/reviewQueue";
import { KnowledgeGapStore } from "../src/stores/knowledgeGaps";
import { MAX_TICKET_CHARS } from "../src/config/settings";
import type { LLM } from "../src/llm/llm";
import type { Ticket } from "../src/types";

const ticket: Ticket = { id: "T1", customerId: "C1", subject: "Mot de passe", body: "Bonjour, je ne peux pas me connecter à mon compte" };
const brokenLlm: LLM = {
  qualify: async () => { throw new NonRetryableError("Claude API: 500 overloaded"); },
  writeReply: async () => { throw new NonRetryableError("Claude API: 500 overloaded"); },
};
const hangingLlm: LLM = {
  qualify: (_t, opts) => new Promise((_, reject) => opts?.signal?.addEventListener("abort", () => reject(new Error("aborted")))),
  writeReply: () => new Promise(() => {}),
};

test("retry: non-retryable errors are not retried", async () => {
  let calls = 0;
  await assert.rejects(withRetry("x", async () => { calls++; throw new NonRetryableError("refused"); }, { firstDelayMs: 1 }));
  assert.equal(calls, 1);
});

test("retry: retryable errors are retried, then succeed", async () => {
  let calls = 0;
  const result = await withRetry("x", async () => { if (++calls < 3) throw new Error("flaky"); return "ok"; }, { firstDelayMs: 1 });
  assert.equal(result, "ok");
  assert.equal(calls, 3);
});

test("deadline: no new attempt once the ticket's time is up", async () => {
  const deadline = new Deadline(0);
  let calls = 0;
  await assert.rejects(withRetry("x", async () => { calls++; return 1; }, { deadline }), /deadline/);
  assert.equal(calls, 0);
});

test("timeout: a hanging call is aborted and rejected", async () => {
  let aborted = false;
  await assert.rejects(
    withTimeout("slow", 20, (signal) => new Promise((resolve) => { signal.addEventListener("abort", () => { aborted = true; }); setTimeout(resolve, 1000); })),
    /timed out/,
  );
  assert.ok(aborted);
});

test("fallback: qualification falls back to keyword rules when the LLM is down", async () => {
  const { qualification, error } = await qualifyTicket(brokenLlm, ticket, { fallback: new KeywordRulesLLM() });
  assert.equal(qualification.category, "account");
  assert.match(error!, /fallback rules/);
});

test("fallback: a hanging LLM hits the deadline, then the safe default is used", async () => {
  const { qualification, error } = await qualifyTicket(hangingLlm, ticket, { deadline: new Deadline(30) });
  assert.deepEqual(qualification, FALLBACK_QUALIFICATION);
  assert.match(error!, /timed out|deadline/);
});

async function agentSetup(llm: LLM) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-agent-"));
  const docs = path.join(dir, "docs");
  fs.mkdirSync(docs);
  fs.writeFileSync(path.join(docs, "account.md"), "# Compte\n\n## Se connecter à son compte\n\nCliquez sur « Mot de passe oublié » sur la page de connexion.\n");
  const store = new LocalVectorStore(path.join(dir, "index.json"));
  await indexDocs(store, docs);
  const deps: AgentDeps = {
    llm,
    fallbackLlm: new KeywordRulesLLM(),
    store,
    crm: new FakeCRM([{ id: "C1", name: "Small Co", tier: "standard", healthScore: 80 }], [], path.join(dir, "outbox.json")),
    notifier: { send: async () => {} },
    reviewQueue: new ReviewQueue(path.join(dir, "queue.json")),
    gaps: new KnowledgeGapStore(path.join(dir, "gaps.json")),
  };
  return deps;
}

test("agent: LLM down -> fallback draft goes to human review, never sent", async () => {
  const deps = await agentSetup(brokenLlm);
  const outcome = await handleTicket(ticket, deps);
  assert.equal(outcome.status, "waiting_for_human");
  assert.ok(outcome.reply?.answered, "the reviewer gets a draft from the fallback");
  assert.ok(outcome.reviewReasons.includes("an error happened while processing"));
});

test("agent: a ticket over the input limit goes to human review", async () => {
  const deps = await agentSetup(new KeywordRulesLLM());
  const outcome = await handleTicket({ ...ticket, body: ticket.body + " x".repeat(MAX_TICKET_CHARS) }, deps);
  assert.equal(outcome.status, "waiting_for_human");
  assert.match(outcome.errors.join(), /too long/);
});

function scriptedFetch(statuses: number[], headers: Record<string, string> = {}) {
  const calls: string[] = [];
  const fn = (async (_url: string, init: RequestInit) => {
    calls.push(init.method!);
    const status = statuses[Math.min(calls.length - 1, statuses.length - 1)];
    return new Response(status === 200 ? "{\"ok\":true}" : "boom", { status, headers });
  }) as unknown as FetchFn;
  return { fn, calls };
}

test("http: GET is retried on 503, honouring Retry-After", async () => {
  const { fn, calls } = scriptedFetch([503, 200], { "retry-after": "0" });
  assert.deepEqual(await requestJson(fn, "https://crm/x", { headers: {} }), { ok: true });
  assert.equal(calls.length, 2);
});

test("http: POST is not retried on 500 (no double reply), but is on 429", async () => {
  const failing = scriptedFetch([500]);
  await assert.rejects(requestJson(failing.fn, "https://crm/x", { method: "POST", headers: {}, body: {} }));
  assert.equal(failing.calls.length, 1);

  const limited = scriptedFetch([429, 200], { "retry-after": "0" });
  await requestJson(limited.fn, "https://crm/x", { method: "POST", headers: {}, body: {} });
  assert.equal(limited.calls.length, 2);
});

test("http: 4xx errors are not retried", async () => {
  const { fn, calls } = scriptedFetch([404]);
  await assert.rejects(requestJson(fn, "https://crm/x", { headers: {} }), /404/);
  assert.equal(calls.length, 1);
});
