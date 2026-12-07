import { test } from "node:test";
import assert from "node:assert/strict";
import { ZendeskCRM } from "../src/integrations/crm/zendesk";
import { HubSpotCRM } from "../src/integrations/crm/hubspot";
import type { CrmMapping } from "../src/integrations/crm/mapping";
import type { FetchFn } from "../src/integrations/http";
import type { Qualification } from "../src/types";

interface Call { method: string; url: string; body: any; auth: string }

function fakeFetch(routes: Record<string, unknown>) {
  const calls: Call[] = [];
  const fn = (async (url: string, init: RequestInit) => {
    const headers = init.headers as Record<string, string>;
    calls.push({ method: init.method!, url, body: init.body ? JSON.parse(init.body as string) : undefined, auth: headers.Authorization });
    const key = Object.keys(routes).find((k) => url.includes(k));
    if (!key) return new Response("not found", { status: 404 });
    return new Response(JSON.stringify(routes[key]), { status: 200 });
  }) as unknown as FetchFn;
  return { fn, calls };
}

const q: Qualification = { category: "billing", priority: "high", language: "fr", sentiment: "negative", sensitiveAction: "refund", confidence: 0.9 };

const mapping: CrmMapping = {
  zendesk: { groups: { Finance: 42 } },
  hubspot: {
    newStageId: "1",
    owners: { Finance: "777" },
    priorities: { low: "LOW", normal: "MEDIUM", high: "HIGH", urgent: "URGENT" },
    tierProperty: "customer_tier",
    healthScoreProperty: "health_score",
  },
};

test("zendesk: fetches new tickets (oldest first) with API-token auth", async () => {
  const { fn, calls } = fakeFetch({
    "/tickets.json": {
      tickets: [
        { id: 103, status: "new", tags: ["ai_processed"], requester_id: 9, subject: "Déjà traité", description: "" },
        { id: 102, status: "open", tags: [], requester_id: 9, subject: "Ouvert", description: "" },
        { id: 101, status: "new", tags: [], requester_id: 9, subject: "Facture", description: "Double paiement" },
      ],
    },
  });
  const zd = new ZendeskCRM("acme", { email: "me@acme.com", apiToken: "TOKEN" }, mapping.zendesk, fn);

  assert.deepEqual(await zd.fetchNewTickets(), [{ id: "101", customerId: "9", subject: "Facture", body: "Double paiement" }]);
  assert.equal(calls[0].url, "https://acme.zendesk.com/api/v2/tickets.json?sort_by=created_at&sort_order=desc&per_page=100");
  assert.equal(calls[0].auth, `Basic ${Buffer.from("me@acme.com/token:TOKEN").toString("base64")}`);
});

test("zendesk: OAuth client credentials — gets a token once, then sends it as Bearer", async () => {
  const { fn, calls } = fakeFetch({
    "/oauth/tokens": { access_token: "ACCESS", token_type: "bearer", expires_in: 3600 },
    "/tickets.json": { tickets: [] },
  });
  const zd = new ZendeskCRM("acme", { clientId: "cs-agent", clientSecret: "SECRET" }, mapping.zendesk, fn);

  await zd.fetchNewTickets();
  await zd.fetchNewTickets();

  assert.equal(calls[0].url, "https://acme.zendesk.com/oauth/tokens");
  assert.equal(calls[0].method, "POST");
  assert.deepEqual(calls[0].body, { grant_type: "client_credentials", client_id: "cs-agent", client_secret: "SECRET", scope: "tickets:read tickets:write users:read organizations:read groups:read" });
  assert.equal(calls.length, 3, "the token is reused, not requested again");
  assert.equal(calls[1].auth, "Bearer ACCESS");
  assert.equal(calls[2].auth, "Bearer ACCESS");
});

test("zendesk: OAuth token is renewed when it is about to expire", async () => {
  const { fn, calls } = fakeFetch({
    "/oauth/tokens": { access_token: "SHORT", expires_in: 30 },
    "/tickets.json": { tickets: [] },
  });
  const zd = new ZendeskCRM("acme", { clientId: "c", clientSecret: "s" }, mapping.zendesk, fn);

  await zd.fetchNewTickets();
  await zd.fetchNewTickets();
  assert.equal(calls.filter((c) => c.url.endsWith("/oauth/tokens")).length, 2);
});

test("zendesk: VIP comes from the organization tags", async () => {
  const { fn } = fakeFetch({
    "/users/9.json": { user: { name: "Jeanne", tags: [], organization_id: 5, user_fields: { health_score: 30 } } },
    "/organizations/5.json": { organization: { tags: ["vip"] } },
  });
  const customer = await new ZendeskCRM("acme", { email: "e", apiToken: "t" }, mapping.zendesk, fn).getCustomer("9");
  assert.deepEqual(customer, { id: "9", name: "Jeanne", tier: "vip", healthScore: 30 });
});

test("zendesk: triage sets group + priority + tags, drafts are private comments", async () => {
  const { fn, calls } = fakeFetch({ "/tickets/": {} });
  const zd = new ZendeskCRM("acme", { email: "e", apiToken: "t" }, mapping.zendesk, fn);

  await zd.updateTicket("101", "Finance", q);
  assert.deepEqual(calls[0].body, { ticket: { priority: "high", group_id: 42 } });
  assert.ok(calls[1].body.tags.includes("ai_processed"));

  await zd.postInternalNote("101", "draft");
  assert.deepEqual(calls[2].body, { ticket: { comment: { body: "draft", public: false } } });

  await zd.postReply("101", "réponse");
  assert.equal(calls[3].body.ticket.comment.public, true);
});

test("hubspot: fetches tickets in the New stage, with their contact", async () => {
  const { fn, calls } = fakeFetch({
    "/tickets/search": { results: [{ id: "55", properties: { subject: "Login", content: "Mot de passe" } }] },
    "/associations/contacts": { results: [{ toObjectId: 1234 }] },
  });
  const hs = new HubSpotCRM("PAT", mapping.hubspot, fn);

  assert.deepEqual(await hs.fetchNewTickets(), [{ id: "55", customerId: "1234", subject: "Login", body: "Mot de passe" }]);
  assert.equal(calls[0].auth, "Bearer PAT");
  assert.equal(calls[0].body.filterGroups[0].filters[0].value, "1");
});

test("hubspot: customer tier and health score from contact properties", async () => {
  const { fn } = fakeFetch({
    "/contacts/1234": { properties: { company: "Acme", customer_tier: "VIP", health_score: "25" } },
  });
  const customer = await new HubSpotCRM("PAT", mapping.hubspot, fn).getCustomer("1234");
  assert.deepEqual(customer, { id: "1234", name: "Acme", tier: "vip", healthScore: 25 });
});

test("hubspot: triage sets priority + owner, notes are attached to the ticket", async () => {
  const { fn, calls } = fakeFetch({ "/tickets/55": {}, "/notes": {} });
  const hs = new HubSpotCRM("PAT", mapping.hubspot, fn);

  await hs.updateTicket("55", "Finance", q);
  assert.deepEqual(calls[0].body, { properties: { hs_ticket_priority: "HIGH", hubspot_owner_id: "777" } });

  await hs.postInternalNote("55", "draft");
  assert.equal(calls[1].body.associations[0].to.id, "55");
  assert.equal(calls[1].body.associations[0].types[0].associationTypeId, 228);
});
