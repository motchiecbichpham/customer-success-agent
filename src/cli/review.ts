import readline from "node:readline/promises";
import { getEnv } from "../config/env";
import type { CRM } from "../integrations/crm/crm";
import { FakeCRM } from "../integrations/crm/fakeCrm";
import { createCrms } from "../integrations/crm/factory";
import { ReviewQueue } from "../stores/reviewQueue";
import { runIfMain } from "./run";

export async function main() {
  const queue = new ReviewQueue();
  const items = queue.list();
  if (items.length === 0) {
    console.log("Nothing to review 🎉");
    return;
  }

  const crms = new Map<string, CRM>([new FakeCRM(), ...createCrms(getEnv())].map((c) => [c.name, c]));
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    for (const item of items) {
      console.log(`\n━━━ [${item.crm}] ${item.ticketId} — ${item.subject}`);
      console.log(`Why: ${item.reasons.join("; ")}`);
      console.log(item.draft ? `\n${item.draft}\n` : "\n(no draft: the docs had no answer — write one yourself in the CRM)\n");

      const crm = crms.get(item.crm);
      if (item.draft && !crm) console.log(`(${item.crm} is not configured in .env: cannot send from here)`);

      const canSend = Boolean(item.draft && crm);
      const choice = (await rl.question(canSend ? "[a]pprove & send / [s]kip / [r]eject > " : "[s]kip / [r]emove > ")).trim();
      if (choice === "a" && crm && item.draft) {
        await crm.postReply(item.ticketId, item.draft);
        queue.remove(item.crm, item.ticketId);
        console.log("Sent ✅");
      } else if (choice === "r") {
        queue.remove(item.crm, item.ticketId);
        console.log("Removed from the queue");
      } else {
        console.log("Skipped");
      }
    }
  } finally {
    rl.close();
  }
}

runIfMain(import.meta, main);
