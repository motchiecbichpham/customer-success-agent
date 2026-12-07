import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { LLM } from "../llm/llm";
import { createLLM } from "../llm/factory";
import { KeywordRulesLLM } from "../llm/keywordRulesLlm";
import { applySafetyNet } from "../rules/keywordRules";
import { qualifyTicket } from "../steps/qualify";
import { chooseTeam } from "../steps/route";
import { REFUND_TEAM, ROUTING, TRIAGE_TEAM } from "../config/constants";
import { getEnv } from "../config/env";
import { fromRoot, PROJECT_ROOT } from "../config/paths";
import type { Qualification, Ticket } from "../types";
import { runIfMain } from "./run";

const env = getEnv();
const SETS = { main: "evals/datasets/triage-testset.json", holdout: "evals/datasets/triage-holdout.json" };
const REPORT = fromRoot(env.EVAL_REPORT);
const CONCURRENCY = env.EVAL_CONCURRENCY;
const FIELDS = ["category", "sensitiveAction", "priority", "language", "sentiment"] as const;
type Field = (typeof FIELDS)[number];
type Expected = Pick<Qualification, Field>;

interface Case { id: string; subject: string; body: string; expected: Expected; note?: string }
interface Result {
  c: Case;
  got: Qualification;
  team: string;
  expectedTeam: string;
  routing: "correct" | "human_triage" | "misrouted";
  error?: string;
  ms: number;
}
interface Engine { name: string; llm: LLM; fallback?: LLM }

const load = (file: string): Case[] => JSON.parse(readFileSync(fromRoot(file), "utf8"));
const testSet = load(SETS.main);
const holdout = existsSync(fromRoot(SETS.holdout)) ? load(SETS.holdout) : [];

const expectedTeamOf = (e: Expected) => (e.sensitiveAction === "refund" ? REFUND_TEAM : ROUTING[e.category]);

async function runCase(engine: Engine, c: Case): Promise<Result> {
  const ticket: Ticket = { id: c.id, customerId: "C002", subject: c.subject, body: c.body };
  const start = Date.now();
  const { qualification, error } = await qualifyTicket(engine.llm, ticket, { fallback: engine.fallback });
  const got = applySafetyNet(qualification, ticket).qualification;
  const team = chooseTeam(got);
  const expectedTeam = expectedTeamOf(c.expected);
  const routing = team === expectedTeam ? "correct" : team === TRIAGE_TEAM ? "human_triage" : "misrouted";
  return { c, got, team, expectedTeam, routing, error, ms: Date.now() - start };
}

async function runAll(engine: Engine, cases: Case[]): Promise<Result[]> {
  const results: Result[] = new Array(cases.length);
  let next = 0;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (next < cases.length) {
      const i = next++;
      results[i] = await runCase(engine, cases[i]);
      process.stdout.write(".");
    }
  }));
  process.stdout.write("\n");
  return results;
}

const ok = (r: Result, f: Field) => r.got[f] === r.c.expected[f];
function metrics(results: Result[]) {
  const n = results.length;
  const count = (p: (r: Result) => boolean) => results.filter(p).length;
  const sensitive = results.filter((r) => r.c.expected.sensitiveAction !== "none");
  return {
    n,
    correct: count((r) => r.routing === "correct"),
    human: count((r) => r.routing === "human_triage"),
    misrouted: count((r) => r.routing === "misrouted"),
    sensitiveTotal: sensitive.length,
    sensitiveCaught: sensitive.filter((r) => r.got.sensitiveAction === r.c.expected.sensitiveAction).length,
    sensitiveMissed: sensitive.filter((r) => r.got.sensitiveAction === "none"),
    falseSensitive: results.filter((r) => r.c.expected.sensitiveAction === "none" && r.got.sensitiveAction !== "none"),
    exact: count((r) => FIELDS.every((f) => ok(r, f))),
    field: Object.fromEntries(FIELDS.map((f) => [f, count((r) => ok(r, f))])) as Record<Field, number>,
    errors: results.filter((r) => r.error),
    meanMs: Math.round(results.reduce((s, r) => s + r.ms, 0) / Math.max(n, 1)),
  };
}

const pct = (n: number, d: number) => (d === 0 ? "–" : `${((100 * n) / d).toFixed(1)}%`);
const frac = (n: number, d: number) => `${n}/${d} (${pct(n, d)})`;
const row = (cells: (string | number)[]) => `| ${cells.join(" | ")} |`;
const table = (head: string[], rows: (string | number)[][]) =>
  [row(head), row(head.map(() => "---")), ...rows.map(row)].join("\n");
const esc = (s: string) => s.replace(/\|/g, "\\|").replace(/\n/g, " ");
const categories = Object.keys(ROUTING) as Qualification["category"][];

function comparison(runs: { engine: Engine; main: Result[]; holdout: Result[] }[]): string {
  const cols = runs.flatMap((r) => [`${r.engine.name}: test set`, ...(holdout.length ? [`${r.engine.name}: holdout`] : [])]);
  const ms = runs.flatMap((r) => [metrics(r.main), ...(holdout.length ? [metrics(r.holdout)] : [])]);
  const line = (label: string, f: (m: ReturnType<typeof metrics>) => string) => [label, ...ms.map(f)];
  return table(["Metric", ...cols], [
    line("**Routed to the right team**", (m) => `**${frac(m.correct, m.n)}**`),
    line("Sent to human triage", (m) => frac(m.human, m.n)),
    line("Sent to the wrong team", (m) => frac(m.misrouted, m.n)),
    line("Sensitive actions caught", (m) => frac(m.sensitiveCaught, m.sensitiveTotal)),
    line("Sensitive actions missed", (m) => String(m.sensitiveMissed.length)),
    line("False sensitive flags", (m) => String(m.falseSensitive.length)),
    ...FIELDS.map((f) => line(`\`${f}\` accuracy`, (m) => pct(m.field[f], m.n))),
    line("All 5 fields right", (m) => frac(m.exact, m.n)),
    line("Errors / fallbacks", (m) => String(m.errors.length)),
    line("Mean time per ticket", (m) => `${m.meanMs} ms`),
  ]);
}

function details(title: string, results: Result[]): string {
  const m = metrics(results);
  const perCategory = categories.map((cat) => {
    const inCat = results.filter((r) => r.c.expected.category === cat);
    const predicted = results.filter((r) => r.got.category === cat);
    const tp = inCat.filter((r) => r.got.category === cat).length;
    const p = predicted.length ? tp / predicted.length : 0;
    const rc = inCat.length ? tp / inCat.length : 0;
    return [cat, inCat.length, pct(tp, predicted.length), pct(tp, inCat.length), (p + rc ? (2 * p * rc) / (p + rc) : 0).toFixed(2)];
  });
  const confusion = categories.map((exp) => [
    `**${exp}**`,
    ...categories.map((got) => results.filter((r) => r.c.expected.category === exp && r.got.category === got).length),
  ]);
  const sensitiveRows = (["refund", "account_deletion", "contract_change"] as const).map((a) => {
    const truth = results.filter((r) => r.c.expected.sensitiveAction === a);
    const flagged = results.filter((r) => r.got.sensitiveAction === a);
    const tp = truth.filter((r) => r.got.sensitiveAction === a).length;
    return [a, truth.length, `${tp}/${truth.length}`, pct(tp, flagged.length)];
  });
  const failures = results.filter((r) => !FIELDS.every((f) => ok(r, f)) || r.routing !== "correct");
  const diff = (r: Result) =>
    FIELDS.filter((f) => !ok(r, f)).map((f) => `${f}: ~~${r.c.expected[f]}~~ → ${r.got[f]}`).join("<br>") || "–";

  return `### ${title}

**Category: precision and recall**

${table(["Category", "Tickets", "Precision", "Recall", "F1"], perCategory)}

**Category confusion matrix** (rows: expected, columns: predicted)

${table(["expected ↓ / predicted →", ...categories], confusion)}

**Sensitive actions** (must never be missed: they force human review, and refunds go to another team)

${table(["Action", "Tickets", "Caught", "Precision"], sensitiveRows)}

${m.sensitiveMissed.length ? `Missed: ${m.sensitiveMissed.map((r) => `${r.c.id} (${r.c.expected.sensitiveAction})`).join(", ")}.` : "None missed."}
${m.falseSensitive.length ? `False alarms: ${m.falseSensitive.map((r) => `${r.c.id} (${r.got.sensitiveAction})`).join(", ")}.` : "No false alarms."}

**Tickets with at least one mistake (${failures.length})**

${failures.length ? table(["Ticket", "Subject", "Wrong fields (expected → got)", "Team (expected → got)"],
  failures.map((r) => [
    r.c.id + (r.c.note ? `<br>_${esc(r.c.note)}_` : ""),
    esc(r.c.subject),
    diff(r),
    r.routing === "correct" ? r.team : `${r.expectedTeam} → **${r.team}**`,
  ])) : "None."}
${m.errors.length ? `\n**Errors**\n\n${m.errors.map((r) => `- ${r.c.id}: ${esc(r.error ?? "")}`).join("\n")}\n` : ""}`;
}

function allTickets(runs: { engine: Engine; main: Result[] }[]): string {
  const icon = (r: Result) => (r.routing === "correct" ? "✅" : r.routing === "human_triage" ? "🟡" : "❌");
  const label = (q: Pick<Qualification, "category" | "sensitiveAction">) =>
    `${q.category}${q.sensitiveAction !== "none" ? ` / ${q.sensitiveAction}` : ""}`;
  const head = ["ID", "Subject", "Expected", ...runs.flatMap((r) => [`${r.engine.name}`, ""])];
  const rows = testSet.map((c, i) => [
    c.id,
    esc(c.subject),
    `${label(c.expected)} · ${c.expected.priority}`,
    ...runs.flatMap((r) => {
      const x = r.main[i];
      return [`${label(x.got)} · ${x.got.priority} · ${x.got.confidence.toFixed(2)}<br>→ ${x.team}`, icon(x)];
    }),
  ]);
  return table(head, rows);
}

function report(runs: { engine: Engine; main: Result[]; holdout: Result[] }[]): string {
  const dist = (f: Field) => {
    const counts: Record<string, number> = {};
    for (const c of testSet) counts[c.expected[f]] = (counts[c.expected[f]] ?? 0) + 1;
    return Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(", ");
  };
  const best = runs[runs.length - 1];

  return `# Triage eval: 100 sample tickets

This document describes the triage test set, how to run it, and the latest results.
It is regenerated by \`npm run eval:triage\`. Only the **Analysis** section is written by hand
(the text between its markers is kept when the report is regenerated).

## What is tested

Steps 1 and 2 of the agent (\`src/steps/qualify.ts\`, \`src/steps/route.ts\`), the same way \`src/agent.ts\` runs them:

1. **Qualify** the ticket (category, priority, language, sentiment, sensitive action, confidence),
   with retries and the keyword-rules fallback.
2. **Safety net** (\`applySafetyNet\`): if the keyword rules see a sensitive action that the model missed, it is added.
3. **Route** with \`chooseTeam\`: confidence < 0.6 → *${TRIAGE_TEAM}*, refund → *${REFUND_TEAM}*, otherwise by category.

The CRM, alerts, RAG replies and human review are not part of this eval.

Engines compared:

- **Keyword rules** (\`src/rules/keywordRules.ts\`): offline and free. They are also the agent's fallback and its sensitive-action safety net.
- **Claude** (\`src/llm/prompts.ts\` holds the prompt), either through the local Claude Code CLI
  (\`src/llm/claudeCodeLlm.ts\`, uses your Claude Code sign-in) or through the API (\`src/llm/claudeLlm.ts\`).

## The test sets

**Test set**: \`${SETS.main}\`: ${testSet.length} tickets, written by hand, labeled with what a human triager should decide
(not with what the current rules output). Tickets are in French and English.

| Field | Distribution of expected labels |
| --- | --- |
${FIELDS.map((f) => `| \`${f}\` | ${dist(f)} |`).join("\n")}

About 20 tickets are deliberately hard and carry a \`note\`: refunds worded without "refund" (TS-016, TS-021),
product bugs that mention invoices (TS-050), feature requests that mention the API or 2FA (TS-083, TS-084),
a GDPR access request that is *not* a deletion (TS-062), prompt injections (TS-049, TS-100),
auto-replies, spam and empty tickets.

**Holdout set**: \`${SETS.holdout}\`: ${holdout.length} new tickets with the same labeling rules, written *before*
the rules and the prompt were improved and never used to tune them. If an engine does much better on the
test set than on the holdout, it has been fitted to the test set.

**Labeling rules**

- \`category\`: the team that must act. A broken feature is \`technical\` even if it is about invoices; asking for a new feature is \`feature_request\` even if it is about the API.
- \`sensitiveAction\`: \`refund\` for any request to get money back (refund, credit note, chargeback); \`contract_change\` for cancel, non-renewal, upgrade, downgrade, adding or removing seats; \`account_deletion\` for erasing the account or personal data.
- \`priority\`: \`urgent\` = the business is blocked now; \`high\` = serious impact or an angry customer; \`low\` = suggestions, thanks, information; otherwise \`normal\`.
- \`sentiment\`: a polite "merci/thanks" is \`neutral\`; \`positive\` needs real praise.
- \`language\`: \`other\` for anything but French and English.
- **Expected team** = *${REFUND_TEAM}* if the action is a refund, otherwise the team mapped to the category in \`ROUTING\`.
  Routing to *${TRIAGE_TEAM}* (low confidence) is counted separately: it is safe, but it costs a human a manual look.

## How to run

\`\`\`bash
npm run eval:triage                                # keyword rules only: offline, free, deterministic
LLM_ENGINE=claude-code npm run eval:triage         # + Claude through your local Claude Code (claude -p)
ANTHROPIC_API_KEY=sk-... npm run eval:triage       # + Claude through the API
EVAL_CONCURRENCY=8 LLM_ENGINE=claude-code npm run eval:triage   # more parallel calls (default ${CONCURRENCY})
\`\`\`

\`CLAUDE_CODE_MODEL\` picks the model for the Claude Code engine (default: your Claude Code default).
To add a case, append an object with \`id\`, \`subject\`, \`body\`, \`expected\` and an optional \`note\`.

## Results

- **Run**: ${new Date().toISOString().slice(0, 16).replace("T", " ")} UTC
- **Engines**: ${runs.map((r) => r.engine.name).join(", ")}

${comparison(runs)}

${runs.map((r) => details(`${r.engine.name}: test set (${testSet.length})`, r.main)).join("\n")}
${holdout.length ? details(`${best.engine.name}: holdout (${holdout.length})`, best.holdout) : ""}
## Analysis

${keptAnalysis()}

## All ${testSet.length} tickets of the test set

Each cell: category / sensitive action · priority · confidence → team. ✅ right team · 🟡 human triage · ❌ wrong team

${allTickets(runs)}
`;
}

const START = "<!-- analysis:start -->";
const END = "<!-- analysis:end -->";
function keptAnalysis(): string {
  if (existsSync(REPORT)) {
    const old = readFileSync(REPORT, "utf8");
    const a = old.indexOf(START), b = old.indexOf(END);
    if (a >= 0 && b > a) return old.slice(a, b + END.length);
  }
  return `${START}\n_Not written yet._\n${END}`;
}

export async function main() {
  const engines: Engine[] = [{ name: "Keyword rules", llm: new KeywordRulesLLM() }];
  const model = createLLM(env);
  if (!(model.llm instanceof KeywordRulesLLM)) engines.push({ name: model.name, llm: model.llm, fallback: model.fallbackLlm });

  const runs = [];
  for (const engine of engines) {
    console.log(`${engine.name}: ${testSet.length} test + ${holdout.length} holdout tickets`);
    runs.push({ engine, main: await runAll(engine, testSet), holdout: await runAll(engine, holdout) });
  }
  writeFileSync(REPORT, report(runs));
  for (const r of runs) {
    const a = metrics(r.main), b = metrics(r.holdout);
    console.log(`${r.engine.name}: right team ${a.correct}/${a.n} (holdout ${b.correct}/${b.n}), sensitive caught ${a.sensitiveCaught}/${a.sensitiveTotal} (holdout ${b.sensitiveCaught}/${b.sensitiveTotal})`);
  }
  console.log(`Report: ${path.relative(PROJECT_ROOT, REPORT)}`);
}

runIfMain(import.meta, main);
