import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type { Chunk } from "../types";
import { DOCS_DIR } from "../config/settings";
import { errorMessage } from "../utils/errors";
import { log } from "../utils/log";
import { chunkMarkdown } from "./chunk";
import { embed } from "./embed";
import type { VectorStore } from "./vectorStore";

export interface IndexReport {
  added: string[];
  updated: string[];
  removed: string[];
  unchanged: string[];
}

export async function indexDocs(store: VectorStore, docsDir = DOCS_DIR): Promise<IndexReport> {
  const report: IndexReport = { added: [], updated: [], removed: [], unchanged: [] };
  const known = await store.fileHashes();
  const files = fs.readdirSync(docsDir).filter((f) => f.endsWith(".md"));

  for (const file of files) {
    const content = fs.readFileSync(path.join(docsDir, file), "utf8");
    const hash = crypto.createHash("sha256").update(content).digest("hex");

    if (known[file] === hash) {
      report.unchanged.push(file);
      continue;
    }

    const chunks: Chunk[] = chunkMarkdown(content).map((text, i) => ({
      id: `${file}#${i + 1}`,
      file,
      text,
      embedding: embed(text),
    }));
    await store.saveFile(file, hash, chunks);
    (known[file] ? report.updated : report.added).push(file);
  }

  for (const file of Object.keys(known)) {
    if (!files.includes(file)) {
      await store.removeFile(file);
      report.removed.push(file);
    }
  }
  return report;
}

export function watchDocs(store: VectorStore, docsDir = DOCS_DIR) {
  let timer: NodeJS.Timeout | undefined;
  fs.watch(docsDir, () => {
    clearTimeout(timer);
    timer = setTimeout(async () => {
      try {
        const r = await indexDocs(store, docsDir);
        log.info(`Re-indexed: +${r.added.length} added, ~${r.updated.length} updated, -${r.removed.length} removed`);
      } catch (error) {
        log.error(`Re-indexing failed: ${errorMessage(error)}`);
      }
    }, 500);
  });
}
