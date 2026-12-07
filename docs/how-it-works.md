# How it works, in detail

[← Back to README](../README.md)

## The steps

Everything starts in [`src/agent.ts`](../src/agent.ts): one function, `handleTicket`, runs the steps in `src/steps/` in order.
It receives everything it uses (LLM, vector store, CRM, notifier, stores) as `AgentDeps`, so tests and the CLIs plug in what they need.
Each step is isolated: a failed Slack alert doesn't stop the reply, and any error sends the ticket to human review.

| Step | File | Detail |
|---|---|---|
| 1. Qualify | `steps/qualify.ts` | LLM output validated with zod; 3 tries, then the fallback engine, then a safe default (human triage). Then the keyword safety net (`rules/keywordRules.ts`, `applySafetyNet`): if the rules see a refund the model missed, they win. |
| 2. Route | `steps/route.ts` | Category → team table in `config/constants.ts`. Refund → Refunds. Confidence below 0.6 → human triage. |
| 3. Alert | `steps/alert.ts` | VIP + (urgent, high priority or negative); health score below 40 + negative; cancellation or deletion. |
| 4. Draft | `steps/draftReply.ts` | Top 3 closest passages (score ≥ 0.2). The model answers **only** from them and cites its sources. |
| 5. Human review | `steps/humanReview.ts` | Lists the reasons to hold the reply. A single one is enough for nothing to reach the customer. The internal note is written in `NOTE_LANGUAGE` (`src/messages.ts`). |
| 6. Gaps | `steps/knowledgeGaps.ts` | Records the question, its topic and its CRM in `.data/knowledge-gaps.json` (`stores/knowledgeGaps.ts`). |

Steps 2, 3 and 5, the safety net, the security checks and the notes are pure functions with no Node APIs:
the n8n workflow runs the same code (see [setup](setup.md#n8n-version)).

## The knowledge base (RAG, `src/rag/`)

1. **Source**: the Markdown files in `docs/knowledge-base/` (in production, synced from Google Drive).
2. **Chunking** (`chunk.ts`): one chunk per `##` section, split again if too long.
3. **Embeddings** (`embed.ts`): a simple local embedding (word hashing) so it runs without a key; replace with a real model in production.
4. **Storage** (`vectorStore.ts` is the interface): a local JSON file (`localVectorStore.ts`), or **Supabase + pgvector** (`supabaseVectorStore.ts`, schema in `supabase/migrations/001_doc_chunks.sql`). `factory.ts` picks one from the environment.
5. **Reindexing** (`indexer.ts`): only added, changed or deleted files are reprocessed. `npm run docs:watch` reindexes on every change.

## Reliability

Fixed values live in `src/config/constants.ts`; the ones you can change are environment variables, validated at start-up by `src/config/env.ts` (see `.env.example`).
Principle: **when in doubt or when something fails, the ticket goes to a human**; it is never lost, and never answered twice.

| Topic | Behavior |
|---|---|
| **Retries (Claude)** | The SDK retries network errors, 408, 429, 5xx and 529 twice (honoring `retry-after`). An unusable answer (invalid JSON, cut off) is requested again up to 3 times. 400, 401, 403, 413 and refusals are never retried. |
| **Retries (CRM, Slack)** | GETs are retried on network errors, timeouts, 408, 429 and 5xx. POST/PUT only on 429: a reply is never posted twice. `Retry-After` honored (30 s max). |
| **Timeouts** | 45 s per Claude request, 60 s to qualify, 120 s to reply, **3 min per ticket** (`TICKET_DEADLINE_MS`). 15 s per CRM call, 5 s for Slack. Past the limit: human review. |
| **Volume** | 20 tickets max per poll (`MAX_TICKETS_PER_POLL`). A failing CRM is polled less and less often (1, 2, 4… up to 10 polls apart). |
| **Partial failures** | A ticket is handled once, even if a step failed (a CRM update, a note): the failure is a review reason, so the ticket is in the review queue. Handling it again would send its alerts and notes twice. |
| **Local files** | The review queue, gap log, processed tickets and local index are JSON files in `DATA_DIR`. Every change takes a lock file and writes through a temporary file, so the worker and `npm run review` can run at the same time. |
| **CRM answers** | Every Zendesk and HubSpot response the agent reads is checked against a schema: an unexpected answer is a clear error, not a ticket with empty fields. |
| **Tokens** | Output: 4,000 to qualify, 8,000 to reply, doubled once if cut off (16,000 max). Input: beyond 20,000 characters (`MAX_TICKET_CHARS`), the ticket is truncated and goes to review. |
| **Fallbacks** | 1) Claude refusal: server-side fallback; 2) Claude unavailable: `CLAUDE_FALLBACK_MODEL`; 3) keyword rules, whose draft **always** goes to review; 4) default qualification → human triage. |

## Security

Code in `src/security/`. Principle: **any text from outside is data, never an instruction**,
and **the model can do nothing but produce validated JSON**.

| Threat | Defense |
|---|---|
| **Injection in a ticket** | Text is cleaned (invisible, bidi and control characters) and wrapped in random-nonce tags (`<ticket_3f9a…>`) the sender cannot close. `detectInjection` spots "ignore previous instructions", fake `SYSTEM:` roles, requests for the prompt or keys…: **always** human review. |
| **Injection in the docs** (poisoned Drive page) | Every retrieved passage is scanned; a suspicious passage is never shown to the model and the ticket goes to review. |
| **Manipulated model** | No tools. Recipient, ticket and team are chosen by the code. It cannot erase a sensitive action: keyword rules win. |
| **Dangerous reply** | `checkReply` blocks sending if the reply cites a source it wasn't given, contains a link or email not in the docs, HTML/script, a secret, or is abnormally long. |
| **Secrets** | `.env` keys are never in a prompt, and `redactSecrets` masks them everywhere (prompts, errors, logs). Secrets pasted by a customer are masked **before** the model, logs, review queue and gap log; the ticket goes to review so someone can advise rotating them. |
| **Sandbox** | `npm run worker:sandboxed` runs Node with `--permission`: read-only access to `dist/`, `node_modules/`, the docs, `fixtures/` and `config/`; writes only to `DATA_DIR`; no child processes, workers, native addons or `eval`. Node doesn't filter the network: in production, restrict egress to the Anthropic, Zendesk, HubSpot, Supabase and Slack domains. |

Detections are heuristics: they **route to human review**, they don't block.
The real safeguard is that no sensitive action goes out without a human.
