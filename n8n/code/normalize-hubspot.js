const cfg = $('Config').first().json;
const event = $('Read HubSpot event').first().json;
const t = $('HubSpot: get ticket').first().json;
const p = (t.properties || {});
const c = ($json.properties || {});

const email = String(c.email || '').toLowerCase();
const domain = email.includes('@') ? email.split('@')[1] : '';
const isVip = String(c.customer_tier || '').toLowerCase() === 'vip'
  || list(cfg.vip_emails).includes(email) || list(cfg.vip_domains).includes(domain);

const subject = CS.redactSecrets(p.subject || '(no subject)');
const description = CS.redactSecrets(String(p.content || '').trim().slice(0, 4000));
const secrets = [...new Set([...subject.found, ...description.found])];

return [{ json: {
  source: 'hubspot',
  ticket_id: String(t.id),
  subject: subject.text,
  description: description.text,
  channel: p.source_type || 'unknown',
  requester_name: [c.firstname, c.lastname].filter(Boolean).join(' '),
  requester_email: email,
  company: c.company || '',
  tier: isVip ? 'vip' : 'standard',
  health_score: Number(c.health_score ?? 100),
  ticket_url: `https://app.hubspot.com/contacts/${event.portal_id}/ticket/${t.id}`,
  security_flags: secrets.length ? [CS.secretsFlag(secrets)] : [],
} }];

function list(text) {
  return String(text || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);
}
