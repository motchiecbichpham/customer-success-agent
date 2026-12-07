import { handleTicket } from "../agent";
import { getEnv } from "../config/env";
import { indexDocs } from "../rag/indexer";
import { FakeCRM } from "../integrations/crm/fakeCrm";
import { createSharedDeps } from "./deps";
import { printOutcome } from "./print";
import { runIfMain } from "./run";

export async function main() {
  const deps = { ...createSharedDeps(getEnv()), crm: new FakeCRM() };

  const report = await indexDocs(deps.store);
  console.log(`Docs indexed: ${report.added.length} added, ${report.updated.length} updated, ${report.unchanged.length} unchanged\n`);

  for (const ticket of await deps.crm.fetchNewTickets()) {
    printOutcome("demo", ticket, await handleTicket(ticket, deps));
  }

  console.log("Next: `npm run review` to approve the waiting replies, `npm run gaps` to see what the docs are missing.");
}

runIfMain(import.meta, main);
