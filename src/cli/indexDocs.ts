import { getEnv } from "../config/env";
import { DOCS_DIR } from "../config/settings";
import { createVectorStore } from "../rag/factory";
import { indexDocs, watchDocs } from "../rag/indexer";
import { runIfMain } from "./run";

export async function main(argv = process.argv) {
  const store = createVectorStore(getEnv());
  const r = await indexDocs(store);
  console.log(`added:     ${r.added.join(", ") || "-"}`);
  console.log(`updated:   ${r.updated.join(", ") || "-"}`);
  console.log(`removed:   ${r.removed.join(", ") || "-"}`);
  console.log(`unchanged: ${r.unchanged.join(", ") || "-"}`);

  if (argv.includes("--watch")) {
    console.log(`\nWatching ${DOCS_DIR} for changes (Ctrl+C to stop)...`);
    watchDocs(store);
  }
}

runIfMain(import.meta, () => main());
