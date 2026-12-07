import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { chunkMarkdown } from "../src/rag/chunk";
import { embed } from "../src/rag/embed";
import { indexDocs } from "../src/rag/indexer";
import { LocalVectorStore } from "../src/rag/localVectorStore";
import { handleTicket, type AgentDeps } from "../src/agent";
import { KeywordRulesLLM } from "../src/llm/keywordRulesLlm";
import { FakeCRM } from "../src/integrations/crm/fakeCrm";
import { ReviewQueue } from "../src/stores/reviewQueue";
import { KnowledgeGapStore } from "../src/stores/knowledgeGaps";
import type { Ticket } from "../src/types";

function setup() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cs-agent-"));
  const docs = path.join(dir, "docs");
  fs.mkdirSync(docs);
  fs.writeFileSync(
    path.join(docs, "account.md"),
    "# Compte\n\n## Réinitialiser son mot de passe\n\nCliquez sur « Mot de passe oublié » sur la page de connexion.\n",
  );
  const store = new LocalVectorStore(path.join(dir, "index.json"));
  const deps: AgentDeps = {
    llm: new KeywordRulesLLM(),
    store,
    crm: new FakeCRM([{ id: "C1", name: "Small Co", tier: "standard", healthScore: 80 }], [], path.join(dir, "outbox.json")),
    notifier: { send: async () => {} },
    reviewQueue: new ReviewQueue(path.join(dir, "queue.json")),
    gaps: new KnowledgeGapStore(path.join(dir, "gaps.json")),
  };
  return { docs, store, deps };
}

test("chunking: one chunk per ## section, lone title dropped", () => {
  const chunks = chunkMarkdown("# Title\n\n## A\n\ntext a\n\n## B\n\ntext b");
  assert.deepEqual(chunks, ["## A\n\ntext a", "## B\n\ntext b"]);
});

test("embeddings: similar texts score higher than unrelated ones", () => {
  const dot = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
  const question = embed("comment réinitialiser mon mot de passe");
  assert.ok(dot(question, embed("Réinitialiser son mot de passe")) > dot(question, embed("Télécharger une facture PDF")));
});

test("re-indexing: only changed files are processed", async () => {
  const { docs, store } = setup();
  assert.deepEqual((await indexDocs(store, docs)).added, ["account.md"]);
  assert.deepEqual((await indexDocs(store, docs)).unchanged, ["account.md"]);

  fs.appendFileSync(path.join(docs, "account.md"), "\n## Nouveau\n\nNouvelle section.\n");
  assert.deepEqual((await indexDocs(store, docs)).updated, ["account.md"]);

  fs.rmSync(path.join(docs, "account.md"));
  assert.deepEqual((await indexDocs(store, docs)).removed, ["account.md"]);
});

test("agent: simple question -> sourced reply sent automatically", async () => {
  const { docs, store, deps } = setup();
  await indexDocs(store, docs);
  const ticket: Ticket = { id: "T1", customerId: "C1", subject: "Mot de passe", body: "Comment réinitialiser mon mot de passe ?" };

  const out = await handleTicket(ticket, deps);
  assert.equal(out.status, "sent");
  assert.deepEqual(out.reply?.sources, ["account.md#1"]);
});

test("agent: refund request -> waits for a human, never sent automatically", async () => {
  const { docs, store, deps } = setup();
  await indexDocs(store, docs);
  const ticket: Ticket = { id: "T2", customerId: "C1", subject: "Remboursement", body: "Je veux un remboursement de ma facture" };

  const out = await handleTicket(ticket, deps);
  assert.equal(out.status, "waiting_for_human");
  assert.equal(deps.reviewQueue.list()[0].ticketId, "T2");
});

test("improvement loop: unanswered question is logged, then answered once the doc exists", async () => {
  const { docs, store, deps } = setup();
  await indexDocs(store, docs);
  const ticket: Ticket = { id: "T3", customerId: "C1", subject: "Export Excel", body: "Peut-on exporter les rapports en Excel ?" };

  const before = await handleTicket(ticket, deps);
  assert.equal(before.reply?.answered, false);
  assert.equal(deps.gaps.list()[0].ticketId, "T3");

  fs.writeFileSync(path.join(docs, "export.md"), "## Exporter les rapports\n\nLes rapports s'exportent en Excel ou CSV depuis le bouton Exporter.\n");
  await indexDocs(store, docs);

  const after = await handleTicket(ticket, deps);
  assert.equal(after.reply?.answered, true);
  assert.deepEqual(after.reply?.sources, ["export.md#1"]);
});
