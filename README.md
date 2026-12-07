# AI Agent for Customer Success

A first-line support agent for **Zendesk** and **HubSpot**. It triages every ticket, routes it to the right team, alerts on unhappy VIPs, answers simple questions from your docs, and hands anything sensitive to a human.

![Technical architecture](docs/architecture-technical.png)

## Impact

Measured on 100 hand-labeled tickets plus a 30-ticket holdout set in French and English ([full report](evals/reports/triage-eval.md)):

| Metric | Claude | Offline keyword rules |
|---|---|---|
| Routed to the right team | **98%** (holdout 96.7%) | 92% (holdout 90%) |
| Sensitive actions caught (refund, cancellation, deletion) | **100%**, none missed | 95% (21/22), 1 missed |
| Category accuracy | **100%** | 95% |
| Time per ticket | ~3.2 s | 3 ms |

- **Simple questions are answered automatically**, from your docs and with sources.
- **Sensitive tickets are never answered alone.** A human approves every refund, cancellation, deletion, VIP or unhappy-customer reply.
- **Gaps in the docs are logged**, so you know which page to write next.

## Built for production

- **Security**: secrets are masked before the model sees them. Prompt injections in tickets or docs are caught. The model has no tools and only returns validated JSON. Every reply is checked before it's sent.
- **Cost**: there's no model call when the docs have no answer. Effort is low for triage and medium for replies, output tokens are capped, and each ticket is processed only once. Only changed docs are re-indexed.
- **Reliability**: a fallback chain (Claude, then a second model, then keyword rules, then a human), safe retries, timeouts and a 3-minute deadline per ticket. When something fails, the ticket goes to a human.
- **Tested**: 56 automated tests (`npm test`), including the n8n workflow's Code nodes run offline, and a reproducible triage eval (`npm run eval:triage`).

## Quick start

```bash
npm install
npm run demo        # the sample tickets in fixtures/, offline, no keys needed
npm test
```

More: [how it works](docs/how-it-works.md) · [setup](docs/setup.md) · [project layout and conventions](docs/conventions.md) · [n8n version](docs/setup.md#n8n-version)
