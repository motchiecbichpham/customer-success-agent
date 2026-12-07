import { handleTicket, type AgentDeps } from "../agent";
import { getEnv, type Env } from "../config/env";
import { CRM_FAILURE_BACKOFF_MAX_POLLS } from "../config/constants";
import { indexDocs } from "../rag/indexer";
import { createCrms } from "../integrations/crm/factory";
import type { CRM } from "../integrations/crm/crm";
import { ProcessedTickets } from "../stores/processedTickets";
import { errorMessage } from "../utils/errors";
import { log } from "../utils/log";
import { sleep } from "../utils/retry";
import { createSharedDeps } from "./deps";
import { printOutcome } from "./print";
import { runIfMain } from "./run";

interface CrmHealth {
  failures: number;
  skip: number;
}

export async function pollOnce(
  crms: CRM[],
  shared: Omit<AgentDeps, "crm">,
  options: { processed: ProcessedTickets; health: Record<string, CrmHealth>; maxTickets: number },
) {
  const { processed, health, maxTickets } = options;
  await indexDocs(shared.store);

  for (const crm of crms) {
    const state = (health[crm.name] ??= { failures: 0, skip: 0 });
    if (state.skip > 0) {
      state.skip--;
      continue;
    }
    const done = processed.ids(crm.name);
    try {
      const fresh = (await crm.fetchNewTickets()).filter((t) => !done.has(t.id));
      const tickets = fresh.slice(0, maxTickets);
      if (fresh.length > tickets.length) log.info(`${crm.name}: ${fresh.length} new tickets, handling ${tickets.length} this poll`);
      for (const ticket of tickets) {
        printOutcome(crm.name, ticket, await handleTicket(ticket, { ...shared, crm }));

        processed.add(crm.name, ticket.id);
      }
      state.failures = 0;
    } catch (error) {
      state.failures++;
      state.skip = Math.min(2 ** (state.failures - 1), CRM_FAILURE_BACKOFF_MAX_POLLS);
      log.error(`${crm.name}: ${errorMessage(error)} (skipping ${state.skip} poll(s))`);
    }
  }
}

export async function main(env: Env = getEnv(), argv = process.argv) {
  const crms = createCrms(env);
  if (crms.length === 0) {
    console.error("No CRM configured. Set ZENDESK_* and/or HUBSPOT_ACCESS_TOKEN in .env (see .env.example).");
    console.error("To try the agent without a CRM, run `npm run demo`.");
    return 1;
  }
  console.log(`CRMs: ${crms.map((c) => c.name).join(", ")}`);

  const shared = createSharedDeps(env);
  const options = { processed: new ProcessedTickets(), health: {}, maxTickets: env.MAX_TICKETS_PER_POLL };
  for (;;) {
    await pollOnce(crms, shared, options);
    if (argv.includes("--once")) return 0;
    await sleep(env.POLL_INTERVAL_SECONDS * 1000);
  }
}

runIfMain(import.meta, () => main());
