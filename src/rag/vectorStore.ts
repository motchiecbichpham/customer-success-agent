import type { Chunk, SearchResult } from "../types";

export interface VectorStore {
  fileHashes(): Promise<Record<string, string>>;

  saveFile(file: string, hash: string, chunks: Chunk[]): Promise<void>;
  removeFile(file: string): Promise<void>;
  search(queryEmbedding: number[], topK: number): Promise<SearchResult[]>;
}
