# Setup

[← Back to README](../README.md)

## Environment variables

Copy `.env.example` to `.env` and fill in what you need (everything is optional):

| Variable | Effect |
|---|---|
| `ANTHROPIC_API_KEY` | Uses Claude (`src/llm/claudeLlm.ts`, structured outputs) instead of keyword rules |
| `LLM_ENGINE` | `api`, `claude-code` (your local Claude Code sign-in) or `rules`. Default: `api` when there is a key, else `rules` |
| `CLAUDE_FALLBACK_MODEL` | Backup model when the main model is unavailable |
| `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Vectors stored in Supabase (run the files in `supabase/migrations/` first) |
| `SLACK_WEBHOOK_URL` | Alerts in a Slack channel |
| `ZENDESK_*`, `HUBSPOT_ACCESS_TOKEN` | CRM connection (next section) |
| `NOTE_LANGUAGE` | `fr` (default) or `en`: language of the notes written for the team |
| `LOG_LEVEL` | `debug`, `info` (default), `warn`, `error` or `silent` |

Every npm script loads `.env` when it exists, and checks every value at start-up (`src/config/env.ts`):
a mistyped value stops the command with a message naming the variable. Then: `npm run demo`.

## Connecting Zendesk and HubSpot

Each CRM implements the same `CRM` interface (`src/integrations/crm/crm.ts`): `fetchNewTickets`,
`getCustomer`, `updateTicket`, `postReply`, `postInternalNote`.

1. In `.env`: `ZENDESK_SUBDOMAIN`, `ZENDESK_CLIENT_ID`, `ZENDESK_CLIENT_SECRET` ("Confidential" OAuth client,
   *client credentials* grant; the older `ZENDESK_EMAIL` + `ZENDESK_API_TOKEN` pair works until 2027-04-30)
   and/or `HUBSPOT_ACCESS_TOKEN` (private app, scopes `tickets`, `crm.objects.contacts.read/write`).
2. Copy `config/crm-mapping.example.json` to `config/crm-mapping.json`: the id of each team (Zendesk groups, HubSpot owners)
   and the id of the "New" status of the HubSpot pipeline. The file is checked when the worker starts.
3. Optional: `npm run crm:seed` creates the sample teams, customers and tickets (`fixtures/`) in a test account and writes their ids to `config/crm-mapping.json`.
4. Test once: `npm run worker -- --once`, then `npm run worker` (checks every 60 s).

| | Zendesk (`crm/zendesk.ts`) | HubSpot (`crm/hubspot.ts`) |
|---|---|---|
| New tickets | status `new`, without the `ai_processed` tag (100 max) | "New" status of the pipeline |
| VIP / at-risk customer | `vip` tag on the user or organization, `health_score` user field | contact properties `customer_tier` (= `vip`) and `health_score` |
| Qualification written | group, priority, tags `ai_billing`, `ai_negative`, `ai_lang_fr`… | priority (`hs_ticket_priority`) and owner |
| Safe reply | public comment sent to the customer | note on the ticket, to be sent from HubSpot |
| Draft to review | private comment (agents only) | note on the ticket |

A ticket is never processed twice (`.data/processed-tickets.json`). If one CRM is down, the other keeps going.
The connectors are tested with a fake `fetch` (`tests/crm.test.ts`): run them on a test account first.

## n8n version

The `n8n/` folder holds the same agent as n8n workflows. The workflows are **generated**: edit `n8n/tools/build.mjs`
and `n8n/code/`, never the n8n UI.
Each step maps to a node: *CRM Webhook* → *Qualify (LLM)* → *Switch (routing)* → *IF VIP/at risk → Slack*
→ *RAG (Supabase Vector Store)* → *IF sensitive → review* → *HTTP Request (CRM)*.

| Workflow | Role |
|---|---|
| **CS Agent · Tickets Zendesk + HubSpot (v2)** | webhook → unified ticket → qualification (Claude) → RAG (Gemini + Supabase) → *Decide* (routing, alerts, review) → CRM, Slack, gaps |
| **CS Agent · Indexation docs Drive → Supabase (v2)** | Google Drive PDFs → chunks → embeddings → Supabase, nightly at 2 am or on demand |

**One implementation.** The Code nodes do not copy the rules: `npm run n8n:build` bundles `src/n8n/shared.ts`
(routing, alerts, review reasons, keyword safety net, secret masking, injection detection, output guard, notes)
and puts it at the top of every Code node that uses it (as `CS`). A change in `src/` reaches n8n at the next build.
What stays n8n-specific: the prompts (Claude nodes), Gemini embeddings and PDF documents, and the `docs_*` thresholds in *Config*.

| Path | Role |
|---|---|
| `n8n/code/*.js` | The Code node scripts: n8n data in, shared rules (`CS.…`) applied, n8n data out |
| `n8n/tools/build.mjs` (`npm run n8n:build`) | Generates `n8n/workflows/*.json`, and test copies in `n8n/.test/` |
| `n8n/tools/test.mjs` (`npm run n8n:test`) | Runs 4 scenarios **inside local n8n** (Zendesk VIP, simple HubSpot question, knowledge gap, indexing), external calls replaced by `n8n/fixtures/scenarios.json`. The test workflow is deleted at the end |
| `n8n/tools/deploy.mjs` (`npm run n8n:deploy`) | Imports both workflows (ids `csAgentTriageV2x`, `csAgentDocsIdxV2`) and creates any missing empty credentials. Running it again replaces them |
| `n8n/originals/` | The workflows as first exported from n8n. `docs-indexing.original.json` is the base the build adds the schedule to |
| `tests/n8n.test.ts` (`npm test`) | Runs the Code nodes offline on the same scenarios, plus security cases, and checks they decide like `src/` |

**Turning it on**

1. n8n > *Credentials*: fill in the 8 "CS Agent · …" credentials (Zendesk, HubSpot, Anthropic, Gemini, Supabase, Google Drive, webhook secrets).
2. Supabase: run `supabase/migrations/002_knowledge_gaps.sql` (`knowledge_gaps` table).
3. *Config* node (in `n8n/tools/build.mjs`): `slack_webhook_url`, `hubspot_portal_id`, `hubspot_owner_map_json`, Zendesk groups, VIP lists, `note_language`. Team names must match `TEAMS` in `src/config/constants.ts`: the build checks it.
4. **Unpin** nodes with pinned data, otherwise manual tests use the sample data.
5. Zendesk: "ticket created" trigger → `POST http://<your-n8n>/webhook/cs-agent/zendesk`, body `{"ticket_id": "{{ticket.id}}"}`, header `X-Webhook-Secret`.
   HubSpot: "Ticket created" workflow → *Send a webhook* to `/webhook/cs-agent/hubspot`, same header.
6. Activate the workflow.
