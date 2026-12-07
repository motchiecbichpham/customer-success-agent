import { KnowledgeGapStore } from "../stores/knowledgeGaps";
import { runIfMain } from "./run";

export async function main() {
  const report = new KnowledgeGapStore().report();
  if (report.length === 0) {
    console.log("No knowledge gaps: every question found an answer in the docs.");
    return;
  }
  console.log("Questions without an answer in the docs — write these pages next:\n");
  for (const group of report) {
    console.log(`${group.category} (${group.count})`);
    for (const q of group.questions) console.log(`  - ${q}`);
  }
  console.log("\nAdd a .md file to docs/knowledge-base/, then run `npm run docs:index` (or keep `npm run docs:watch` open).");
}

runIfMain(import.meta, main);
