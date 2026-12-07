import path from "node:path";
import type { Chunk } from "../types";
import { DATA_DIR } from "../config/settings";
import { readJson, updateJson } from "../utils/json";
import { cosineSimilarity } from "./embed";
import type { VectorStore } from "./vectorStore";

interface LocalIndex {
  hashes: Record<string, string>;
  chunks: Chunk[];
}

const EMPTY: LocalIndex = { hashes: {}, chunks: [] };

export class LocalVectorStore implements VectorStore {
  constructor(private file = path.join(DATA_DIR, "index.json")) {}

  private load(): LocalIndex {
    return readJson<LocalIndex>(this.file, EMPTY);
  }

  async fileHashes() {
    return this.load().hashes;
  }

  async saveFile(file: string, hash: string, chunks: Chunk[]) {
    updateJson<LocalIndex>(this.file, EMPTY, (index) => ({
      hashes: { ...index.hashes, [file]: hash },
      chunks: index.chunks.filter((c) => c.file !== file).concat(chunks),
    }));
  }

  async removeFile(file: string) {
    updateJson<LocalIndex>(this.file, EMPTY, (index) => {
      const { [file]: _, ...hashes } = index.hashes;
      return { hashes, chunks: index.chunks.filter((c) => c.file !== file) };
    });
  }

  async search(queryEmbedding: number[], topK: number) {
    return this.load()
      .chunks.map((chunk) => ({ chunk, score: cosineSimilarity(queryEmbedding, chunk.embedding) }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }
}
