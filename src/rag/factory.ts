import type { Env } from "../config/env";
import { LocalVectorStore } from "./localVectorStore";
import { SupabaseVectorStore } from "./supabaseVectorStore";
import type { VectorStore } from "./vectorStore";

export function createVectorStore(env: Env): VectorStore {
  if (env.SUPABASE_URL && env.SUPABASE_SERVICE_KEY) return new SupabaseVectorStore(env.SUPABASE_URL, env.SUPABASE_SERVICE_KEY);
  return new LocalVectorStore();
}
