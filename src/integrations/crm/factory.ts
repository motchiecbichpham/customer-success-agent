import type { Env } from "../../config/env";
import type { CRM } from "./crm";
import { loadCrmMapping } from "./mapping";
import { HubSpotCRM } from "./hubspot";
import { ZendeskCRM, type ZendeskAuth } from "./zendesk";

export function createCrms(env: Env): CRM[] {
  const zendeskAuth: ZendeskAuth | undefined =
    env.ZENDESK_CLIENT_ID && env.ZENDESK_CLIENT_SECRET
      ? { clientId: env.ZENDESK_CLIENT_ID, clientSecret: env.ZENDESK_CLIENT_SECRET, scope: env.ZENDESK_OAUTH_SCOPE }
      : env.ZENDESK_EMAIL && env.ZENDESK_API_TOKEN
        ? { email: env.ZENDESK_EMAIL, apiToken: env.ZENDESK_API_TOKEN }
        : undefined;
  const wantsZendesk = Boolean(env.ZENDESK_SUBDOMAIN && zendeskAuth);
  if (!wantsZendesk && !env.HUBSPOT_ACCESS_TOKEN) return [];

  const mapping = loadCrmMapping();
  const crms: CRM[] = [];
  if (env.ZENDESK_SUBDOMAIN && zendeskAuth) {
    crms.push(new ZendeskCRM(env.ZENDESK_SUBDOMAIN, zendeskAuth, mapping.zendesk));
  }
  if (env.HUBSPOT_ACCESS_TOKEN) {
    crms.push(new HubSpotCRM(env.HUBSPOT_ACCESS_TOKEN, mapping.hubspot, fetch, env.NOTE_LANGUAGE));
  }
  return crms;
}
