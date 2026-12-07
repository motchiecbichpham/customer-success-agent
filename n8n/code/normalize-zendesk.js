const cfg = $('Config').first().json;
const t = $json.ticket || {};
const requester = ($json.users || []).find((u) => u.id === t.requester_id) || {};
const org = ($json.organizations || []).find((o) => o.id === requester.organization_id) || {};

const email = String(requester.email || '').toLowerCase();
const domain = email.includes('@') ? email.split('@')[1] : '';
const tags = [...(requester.tags || []), ...(org.tags || [])];
const isVip = tags.includes('vip') || list(cfg.vip_emails).includes(email) || list(cfg.vip_domains).includes(domain);

const subject = CS.redactSecrets(t.subject || '(no subject)');
const description = CS.redactSecrets(clean(t.description));
const secrets = [...new Set([...subject.found, ...description.found])];

return [{ json: {
  source: 'zendesk',
  ticket_id: String(t.id),
  subject: subject.text,
  description: description.text,
  channel: (t.via && t.via.channel) || 'unknown',
  requester_name: requester.name || '',
  requester_email: email,
  company: org.name || '',
  tier: isVip ? 'vip' : 'standard',
  health_score: Number((requester.user_fields || {}).health_score ?? 100),
  ticket_url: `https://${cfg.zendesk_subdomain}.zendesk.com/agent/tickets/${t.id}`,
  security_flags: secrets.length ? [CS.secretsFlag(secrets)] : [],
} }];

function list(text) {
  return String(text || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
}

function clean(text) {
  return String(text || '')
    .split(/\n-{2,}\s*Original Message|\nOn .+wrote:|\n>/)[0]
    .replace(/\s+\n/g, '\n').trim().slice(0, 4000);
}
