import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { Chunk, SearchResult } from "../types";
import type { VectorStore } from "./vectorStore";

export class SupabaseVectorStore implements VectorStore {
  private db: SupabaseClient;

  constructor(url: string, key: string) {
    this.db = createClient(url, key);
  }

  async fileHashes() {
    const { data, error } = await this.db.from("indexed_files").select("file, hash");
    if (error) throw error;
    return Object.fromEntries(data.map((row) => [row.file, row.hash]));
  }

  async saveFile(file: string, hash: string, chunks: Chunk[]) {
    await this.removeFile(file);
    const rows = chunks.map((c) => ({ id: c.id, file: c.file, content: c.text, embedding: c.embedding }));
    const insert = await this.db.from("doc_chunks").insert(rows);
    if (insert.error) throw insert.error;
    const upsert = await this.db.from("indexed_files").upsert({ file, hash });
    if (upsert.error) throw upsert.error;
  }

  async removeFile(file: string) {
    const del = await this.db.from("doc_chunks").delete().eq("file", file);
    if (del.error) throw del.error;
    await this.db.from("indexed_files").delete().eq("file", file);
  }

  async search(queryEmbedding: number[], topK: number): Promise<SearchResult[]> {
    const { data, error } = await this.db.rpc("match_doc_chunks", {
      query_embedding: queryEmbedding,
      match_count: topK,
    });
    if (error) throw error;
    return data.map((row: { id: string; file: string; content: string; similarity: number }) => ({
      chunk: { id: row.id, file: row.file, text: row.content, embedding: [] },
      score: row.similarity,
    }));
  }
}
