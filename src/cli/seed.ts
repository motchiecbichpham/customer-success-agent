import fs from "node:fs";
import path from "node:path";
import customers from "../../fixtures/customers.json" with { type: "json" };
import tickets from "../../fixtures/tickets.json" with { type: "json" };
import { TEAMS } from "../config/constants";
import { getEnv } from "../config/env";
import { CRM_MAPPING_FILE } from "../config/settings";
import { CRM_MAPPING_EXAMPLE } from "../config/paths";
import { requestJson } from "../integrations/http";
import { runIfMain } from "./run";

const env = getEnv();
const emailOf = (customerId: string) => `${customerId.toLowerCase()}@example.com`;
const nameOf = (customerId: string) => customers.find((c) => c.id === customerId)!.name;

async function seedZendesk(): Promise<Record<string, number>> {
  const host = `https://${env.ZENDESK_SUBDOMAIN}.zendesk.com`;
  const { access_token } = await requestJson(fetch, `${host}/oauth/tokens`, {
    method: "POST",
    headers: {},
    body: {
      grant_type: "client_credentials",
      client_id: env.ZENDESK_CLIENT_ID,
      client_secret: env.ZENDESK_CLIENT_SECRET,
      scope: "tickets:read tickets:write users:read users:write organizations:read organizations:write groups:read groups:write account_settings:read",
    },
  }) as any;
  const zd = async (method: string, p: string, body?: unknown): Promise<any> =>
    requestJson(fetch, `${host}/api/v2${p}`, { method, headers: { Authorization: `Bearer ${access_token}` }, body });

  const { groups } = await zd("GET", "/groups.json");
  const groupIds: Record<string, number> = {};
  for (const team of TEAMS) {
    const found = groups.find((g: any) => g.name === team);
    groupIds[team] = found ? found.id : (await zd("POST", "/groups.json", { group: { name: team } })).group.id;
    console.log(`  group ${team}: ${groupIds[team]}${found ? "" : " (created)"}`);
  }

  let hasHealthField = true;
  try {
    const { user_fields } = await zd("GET", "/user_fields.json");
    hasHealthField = user_fields.some((f: any) => f.key === "health_score");
  } catch {
    console.log("  ⚠ user fields not readable (scope missing): assuming health_score exists");
  }
  if (!hasHealthField) console.log("  ⚠ user field health_score missing: Admin Center > People > User fields > Number, key health_score");

  const userIds: Record<string, number> = {};
  for (const c of customers) {
    const { organizations } = await zd("GET", `/organizations/search.json?name=${encodeURIComponent(c.name)}`);
    const tags = c.tier === "vip" ? ["vip"] : [];
    const org = organizations[0]
      ? (await zd("PUT", `/organizations/${organizations[0].id}.json`, { organization: { tags } })).organization
      : (await zd("POST", "/organizations.json", { organization: { name: c.name, tags } })).organization;

    const user = { name: `Contact ${c.name}`, email: emailOf(c.id), organization_id: org.id, role: "end-user" };
    let saved;
    try {
      saved = await zd("POST", "/users/create_or_update.json", { user: { ...user, user_fields: { health_score: c.healthScore } } });
    } catch (err) {
      if (!String(err).includes("health_score")) throw err;
      saved = await zd("POST", "/users/create_or_update.json", { user });
      console.log(`  ⚠ ${c.name}: health_score not saved (user field missing)`);
    }
    userIds[c.id] = saved.user.id;
    console.log(`  customer ${c.name}: org ${org.id}${c.tier === "vip" ? " [vip]" : ""}, user ${saved.user.id}, health ${c.healthScore}`);
  }

  for (const t of tickets) {
    const externalId = `seed-${t.id}`;
    const { tickets: existing } = await zd("GET", `/tickets.json?external_id=${externalId}`);
    if (existing.length) {
      const old = existing[0];
      if (old.status === "open" && old.assignee_id && !old.tags.includes("ai_processed")) {
        await zd("PUT", `/tickets/${old.id}.json`, { ticket: { status: "new", assignee_id: null } });
        console.log(`  ticket ${t.id}: #${old.id} reset to new`);
      } else console.log(`  ticket ${t.id}: #${old.id} already there (${old.status})`);
      continue;
    }
    const { ticket } = await zd("POST", "/tickets.json", {
      ticket: {
        subject: t.subject, comment: { body: t.body, public: true }, requester_id: userIds[t.customerId], external_id: externalId,
        status: "new", assignee_id: null,
      },
    });
    console.log(`  ticket ${t.id}: #${ticket.id} created — ${t.subject}`);
  }
  return groupIds;
}

async function seedHubSpot(): Promise<Record<string, string>> {
  const hs = async (method: string, p: string, body?: unknown): Promise<any> =>
    requestJson(fetch, `https://api.hubapi.com${p}`, { method, headers: { Authorization: `Bearer ${env.HUBSPOT_ACCESS_TOKEN}` }, body });

  const properties = [
    {
      name: "customer_tier", label: "Customer tier", type: "enumeration", fieldType: "select", groupName: "contactinformation",
      options: [{ label: "VIP", value: "vip" }, { label: "Standard", value: "standard" }],
    },
    { name: "health_score", label: "Health score", type: "number", fieldType: "number", groupName: "contactinformation" },
  ];
  for (const prop of properties) {
    try {
      await hs("POST", "/crm/v3/properties/contacts", prop);
      console.log(`  property ${prop.name}: created`);
    } catch (err) {
      if (!String(err).includes("409")) throw err;
      console.log(`  property ${prop.name}: already there`);
    }
  }

  const contactIds: Record<string, string> = {};
  const { results } = await hs("POST", "/crm/v3/objects/contacts/batch/upsert", {
    inputs: customers.map((c) => ({
      idProperty: "email",
      id: emailOf(c.id),
      properties: { email: emailOf(c.id), firstname: "Contact", lastname: c.name, company: c.name, customer_tier: c.tier, health_score: String(c.healthScore) },
    })),
  });
  for (const r of results) {
    const c = customers.find((x) => emailOf(x.id) === r.properties.email)!;
    contactIds[c.id] = r.id;
    console.log(`  contact ${c.name}: ${r.id} (${c.tier}, health ${c.healthScore})`);
  }

  for (const t of tickets) {
    const subject = `[seed ${t.id}] ${t.subject}`;
    const found = await hs("POST", "/crm/v3/objects/tickets/search", {
      filterGroups: [{ filters: [{ propertyName: "subject", operator: "EQ", value: subject }] }],
      limit: 1,
    });
    if (found.total) {
      console.log(`  ticket ${t.id}: ${found.results[0].id} already there`);
      continue;
    }
    const ticket = await hs("POST", "/crm/v3/objects/tickets", {
      properties: { subject, content: t.body, hs_pipeline: "0", hs_pipeline_stage: "1" },
      associations: [{ to: { id: contactIds[t.customerId] }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 16 }] }],
    });
    console.log(`  ticket ${t.id}: ${ticket.id} created — ${nameOf(t.customerId)}`);
  }

  try {
    const { results: owners } = await hs("GET", "/crm/v3/owners");
    if (owners[0]) {
      console.log(`  owner for every team: ${owners[0].id} (${owners[0].email})`);
      return Object.fromEntries(TEAMS.map((team) => [team, String(owners[0].id)]));
    }
  } catch {
    console.log("  ⚠ owners not readable (scope crm.objects.owners.read missing): owners left empty");
  }
  return {};
}

export async function main() {
  const mappingPath = CRM_MAPPING_FILE;
  const mapping = JSON.parse(fs.readFileSync(fs.existsSync(mappingPath) ? mappingPath : CRM_MAPPING_EXAMPLE, "utf8"));

  for (const [name, run, ready] of [
    ["Zendesk", async () => { mapping.zendesk.groups = await seedZendesk(); }, env.ZENDESK_SUBDOMAIN && env.ZENDESK_CLIENT_ID],
    ["HubSpot", async () => { const owners = await seedHubSpot(); if (Object.keys(owners).length) mapping.hubspot.owners = owners; }, env.HUBSPOT_ACCESS_TOKEN],
  ] as const) {
    if (!ready) { console.log(`${name}: skipped (no credentials in .env)`); continue; }
    console.log(`${name}:`);
    try { await run(); } catch (err) { console.log(`  ✖ ${String(err).replace(/[A-Za-z0-9_-]{40,}/g, "***")}`); }
  }

  fs.mkdirSync(path.dirname(mappingPath), { recursive: true });
  fs.writeFileSync(mappingPath, JSON.stringify(mapping, null, 2) + "\n");
  console.log(`\n${path.relative(process.cwd(), mappingPath)} written. Zendesk groups for n8n Config (zendesk_group_map_json):\n${JSON.stringify(mapping.zendesk.groups)}`);
}

runIfMain(import.meta, main);
