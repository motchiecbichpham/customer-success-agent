import path from "node:path";
import { DATA_DIR } from "../config/settings";
import { readJson, updateJson } from "../utils/json";

export class ProcessedTickets {
  constructor(private file = path.join(DATA_DIR, "processed-tickets.json")) {}

  ids(crm: string): Set<string> {
    return new Set(readJson<Record<string, string[]>>(this.file, {})[crm] ?? []);
  }

  add(crm: string, ticketId: string) {
    updateJson<Record<string, string[]>>(this.file, {}, (all) => ({
      ...all,
      [crm]: [...new Set([...(all[crm] ?? []), ticketId])],
    }));
  }
}
