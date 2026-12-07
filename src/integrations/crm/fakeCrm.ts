import path from "node:path";
import type { Customer, Qualification, Ticket } from "../../types";
import { DATA_DIR } from "../../config/settings";
import { FIXTURES_DIR } from "../../config/paths";
import { readJson, updateJson } from "../../utils/json";
import type { CRM } from "./crm";

export class FakeCRM implements CRM {
  name = "fake";

  constructor(
    private customers: Customer[] = readJson<Customer[]>(path.join(FIXTURES_DIR, "customers.json"), []),
    private tickets: Ticket[] = readJson<Ticket[]>(path.join(FIXTURES_DIR, "tickets.json"), []),
    private outbox = path.join(DATA_DIR, "crm-outbox.json"),
  ) {}

  async fetchNewTickets() {
    return this.tickets;
  }

  async getCustomer(customerId: string) {
    return this.customers.find((c) => c.id === customerId);
  }

  async updateTicket(ticketId: string, team: string, q: Qualification) {
    this.append({ type: "update", ticketId, team, priority: q.priority });
  }

  async postReply(ticketId: string, text: string) {
    this.append({ type: "reply", ticketId, text });
  }

  async postInternalNote(ticketId: string, text: string) {
    this.append({ type: "internal_note", ticketId, text });
  }

  private append(event: object) {
    updateJson<object[]>(this.outbox, [], (events) => [...events, { ...event, at: new Date().toISOString() }]);
  }
}
