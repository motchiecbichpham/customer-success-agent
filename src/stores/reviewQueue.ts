import path from "node:path";
import { DATA_DIR } from "../config/settings";
import { readJson, updateJson } from "../utils/json";

export interface PendingReview {
  crm: string;
  ticketId: string;
  subject: string;
  reasons: string[];
  draft: string;
  sources: string[];
  createdAt: string;
}

export class ReviewQueue {
  constructor(private file = path.join(DATA_DIR, "review-queue.json")) {}

  list(): PendingReview[] {
    return readJson<PendingReview[]>(this.file, []);
  }

  add(item: Omit<PendingReview, "createdAt">) {
    updateJson<PendingReview[]>(this.file, [], (items) => [
      ...items.filter((i) => !(i.crm === item.crm && i.ticketId === item.ticketId)),
      { ...item, createdAt: new Date().toISOString() },
    ]);
  }

  remove(crm: string, ticketId: string) {
    updateJson<PendingReview[]>(this.file, [], (items) => items.filter((i) => !(i.crm === crm && i.ticketId === ticketId)));
  }
}
