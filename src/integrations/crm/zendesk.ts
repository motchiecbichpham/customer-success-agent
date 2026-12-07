import { z } from "zod";
import type { Customer, Qualification, Ticket } from "../../types";
import type { CRM } from "./crm";
import type { CrmMapping } from "./mapping";
import { requestJson, type FetchFn } from "../http";

export type ZendeskAuth =
  | { clientId: string; clientSecret: string; scope?: string }
  | { email: string; apiToken: string };

export const DEFAULT_OAUTH_SCOPE = "tickets:read tickets:write users:read organizations:read groups:read";

const RENEW_MARGIN_SECONDS = 60;

const id = z.union([z.number(), z.string()]);
const TokenResponse = z.object({ access_token: z.string(), expires_in: z.number().nullish() });
const TicketsResponse = z.object({
  tickets: z.array(z.object({
    id,
    status: z.string(),
    tags: z.array(z.string()).nullish(),
    requester_id: id,
    subject: z.string().nullish(),
    description: z.string().nullish(),
  })),
});
const UserResponse = z.object({
  user: z.object({
    name: z.string(),
    tags: z.array(z.string()).nullish(),
    organization_id: id.nullish(),
    user_fields: z.record(z.string(), z.unknown()).nullish(),
  }).nullish(),
});
const OrganizationResponse = z.object({ organization: z.object({ tags: z.array(z.string()).nullish() }).nullish() });

export class ZendeskCRM implements CRM {
  name = "zendesk";
  private baseUrl: string;
  private token?: { value: string; expiresAt: number };

  constructor(
    private subdomain: string,
    private auth: ZendeskAuth,
    private mapping: CrmMapping["zendesk"],
    private fetchFn: FetchFn = fetch,
  ) {
    this.baseUrl = `https://${subdomain}.zendesk.com/api/v2`;
  }

  private async authorization(): Promise<string> {
    if ("apiToken" in this.auth) {
      return `Basic ${Buffer.from(`${this.auth.email}/token:${this.auth.apiToken}`).toString("base64")}`;
    }
    if (!this.token || Date.now() >= this.token.expiresAt) {
      const data = await requestJson(this.fetchFn, `https://${this.subdomain}.zendesk.com/oauth/tokens`, {
        method: "POST",
        headers: {},
        body: { grant_type: "client_credentials", client_id: this.auth.clientId, client_secret: this.auth.clientSecret, scope: this.auth.scope ?? DEFAULT_OAUTH_SCOPE },
        schema: TokenResponse,
      });
      const lifetime = data.expires_in ? data.expires_in - RENEW_MARGIN_SECONDS : Infinity;
      this.token = { value: data.access_token, expiresAt: Date.now() + lifetime * 1000 };
    }
    return `Bearer ${this.token.value}`;
  }

  private async get<S extends z.ZodType>(path: string, schema: S): Promise<z.infer<S>> {
    const headers = { Authorization: await this.authorization() };
    return requestJson(this.fetchFn, `${this.baseUrl}${path}`, { headers, schema });
  }

  private async put(path: string, body: unknown): Promise<void> {
    const headers = { Authorization: await this.authorization() };
    await requestJson(this.fetchFn, `${this.baseUrl}${path}`, { method: "PUT", headers, body });
  }

  async fetchNewTickets(): Promise<Ticket[]> {
    const data = await this.get("/tickets.json?sort_by=created_at&sort_order=desc&per_page=100", TicketsResponse);
    const fresh = data.tickets.filter((t) => t.status === "new" && !(t.tags ?? []).includes("ai_processed"));
    return fresh.reverse().map((t) => ({
      id: String(t.id),
      customerId: String(t.requester_id),
      subject: t.subject ?? "",
      body: t.description ?? "",
    }));
  }

  async getCustomer(customerId: string): Promise<Customer | undefined> {
    const { user } = await this.get(`/users/${customerId}.json`, UserResponse);
    if (!user) return undefined;

    let tags: string[] = user.tags ?? [];
    if (user.organization_id) {
      const { organization } = await this.get(`/organizations/${user.organization_id}.json`, OrganizationResponse);
      tags = tags.concat(organization?.tags ?? []);
    }
    return {
      id: customerId,
      name: user.name,
      tier: tags.includes("vip") ? "vip" : "standard",
      healthScore: Number(user.user_fields?.health_score ?? 100),
    };
  }

  async updateTicket(ticketId: string, team: string, q: Qualification) {
    const groupId = this.mapping.groups[team];
    await this.put(`/tickets/${ticketId}.json`, {
      ticket: {
        priority: q.priority,
        ...(groupId ? { group_id: groupId } : {}),
      },
    });
    await this.put(`/tickets/${ticketId}/tags.json`, {
      tags: ["ai_processed", `ai_${q.category}`, `ai_${q.sentiment}`, `ai_lang_${q.language}`],
    });
  }

  async postReply(ticketId: string, text: string) {
    await this.put(`/tickets/${ticketId}.json`, {
      ticket: { status: "open", comment: { body: text, public: true } },
    });
  }

  async postInternalNote(ticketId: string, text: string) {
    await this.put(`/tickets/${ticketId}.json`, { ticket: { comment: { body: text, public: false } } });
  }
}
