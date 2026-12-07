import { z } from "zod";
import type { Customer, Qualification, Ticket } from "../../types";
import { approvedReplyNote, type NoteLanguage } from "../../messages";
import type { CRM } from "./crm";
import type { CrmMapping } from "./mapping";
import { requestJson, type FetchFn } from "../http";

const BASE_URL = "https://api.hubapi.com";
const NOTE_TO_TICKET = 228;

const id = z.union([z.number(), z.string()]);
const SearchResponse = z.object({
  results: z.array(z.object({
    id,
    properties: z.object({ subject: z.string().nullish(), content: z.string().nullish() }),
  })),
});
const AssociationsResponse = z.object({ results: z.array(z.object({ toObjectId: id })).nullish() });
const ContactResponse = z.object({ properties: z.record(z.string(), z.string().nullish()) });

export class HubSpotCRM implements CRM {
  name = "hubspot";
  private headers: Record<string, string>;

  constructor(
    accessToken: string,
    private mapping: CrmMapping["hubspot"],
    private fetchFn: FetchFn = fetch,
    private noteLanguage: NoteLanguage = "fr",
  ) {
    this.headers = { Authorization: `Bearer ${accessToken}` };
  }

  private call<S extends z.ZodType>(method: string, path: string, body: unknown, schema: S): Promise<z.infer<S>>;
  private call(method: string, path: string, body?: unknown): Promise<unknown>;
  private call(method: string, path: string, body?: unknown, schema?: z.ZodType) {
    const url = `${BASE_URL}${path}`;
    const options = { method, headers: this.headers, body };
    return schema ? requestJson(this.fetchFn, url, { ...options, schema }) : requestJson(this.fetchFn, url, options);
  }

  async fetchNewTickets(): Promise<Ticket[]> {
    const data = await this.call("POST", "/crm/v3/objects/tickets/search", {
      filterGroups: [{ filters: [{ propertyName: "hs_pipeline_stage", operator: "EQ", value: this.mapping.newStageId }] }],
      properties: ["subject", "content"],
      sorts: [{ propertyName: "createdate", direction: "ASCENDING" }],
      limit: 50,
    }, SearchResponse);

    const tickets: Ticket[] = [];
    for (const t of data.results) {
      tickets.push({
        id: String(t.id),
        customerId: await this.firstContactId(String(t.id)),
        subject: t.properties.subject ?? "",
        body: t.properties.content ?? "",
      });
    }
    return tickets;
  }

  private async firstContactId(ticketId: string): Promise<string> {
    const data = await this.call("GET", `/crm/v4/objects/tickets/${ticketId}/associations/contacts`, undefined, AssociationsResponse);
    return data.results?.[0] ? String(data.results[0].toObjectId) : "";
  }

  async getCustomer(customerId: string): Promise<Customer | undefined> {
    if (!customerId) return undefined;
    const { tierProperty, healthScoreProperty } = this.mapping;
    const props = ["firstname", "lastname", "company", tierProperty, healthScoreProperty].join(",");
    const contact = await this.call("GET", `/crm/v3/objects/contacts/${customerId}?properties=${props}`, undefined, ContactResponse);
    const p = contact.properties;
    return {
      id: customerId,
      name: p.company || [p.firstname, p.lastname].filter(Boolean).join(" ") || customerId,
      tier: String(p[tierProperty] ?? "").toLowerCase() === "vip" ? "vip" : "standard",
      healthScore: Number(p[healthScoreProperty] ?? 100),
    };
  }

  async updateTicket(ticketId: string, team: string, q: Qualification) {
    const ownerId = this.mapping.owners[team];
    await this.call("PATCH", `/crm/v3/objects/tickets/${ticketId}`, {
      properties: {
        hs_ticket_priority: this.mapping.priorities[q.priority],
        ...(ownerId ? { hubspot_owner_id: ownerId } : {}),
      },
    });
  }

  async postReply(ticketId: string, text: string) {
    await this.addNote(ticketId, approvedReplyNote(this.noteLanguage, text));
  }

  async postInternalNote(ticketId: string, text: string) {
    await this.addNote(ticketId, text);
  }

  private async addNote(ticketId: string, text: string) {
    await this.call("POST", "/crm/v3/objects/notes", {
      properties: { hs_timestamp: new Date().toISOString(), hs_note_body: text.replace(/\n/g, "<br>") },
      associations: [
        { to: { id: ticketId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: NOTE_TO_TICKET }] },
      ],
    });
  }
}
