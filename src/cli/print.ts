import type { Ticket, TicketOutcome } from "../types";
import { redactSecrets } from "../security/secrets";

export function printOutcome(source: string, ticket: Ticket, out: TicketOutcome) {
  const q = out.qualification;
  console.log(`━━━ [${source}] ${ticket.id} — ${redactSecrets(ticket.subject).text}`);
  for (const a of out.alerts) console.log(`  🔔 ${a}`);
  console.log(`  category=${q.category} priority=${q.priority} lang=${q.language} sentiment=${q.sentiment} confidence=${q.confidence}`);
  console.log(`  → team: ${out.team}`);
  if (out.reply?.answered) console.log(`  → reply drafted from: ${out.reply.sources.join(", ")}`);
  else console.log(`  → no answer in the docs (logged as knowledge gap)`);
  if (out.status === "sent") console.log(`  ✅ reply sent automatically`);
  else console.log(`  ✋ waiting for human review: ${out.reviewReasons.join("; ")}`);
  for (const e of out.errors) console.log(`  ❌ ${e}`);
  console.log();
}
