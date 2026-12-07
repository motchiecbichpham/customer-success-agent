const cfg = $('Config').first().json;
const t = $('Ticket').first().json;
const classified = $('Classify Ticket').first().json.output;
const doc = $('Check answer').first().json;
const lang = cfg.note_language || 'fr';

const ticket = { id: t.ticket_id, customerId: t.requester_email, subject: t.subject, body: t.description };
const customer = {
  id: t.requester_email,
  name: t.company || t.requester_name || t.requester_email,
  tier: t.tier,
  healthScore: Number(t.health_score),
};

const aiFailed = !classified;
const securityFlags = [...(t.security_flags || [])];
const net = CS.applySafetyNet(aiFailed ? CS.FALLBACK_QUALIFICATION : classified, ticket);
const q = net.qualification;
if (net.flag) securityFlags.push(net.flag);
const injection = CS.detectInjection(`${t.subject}\n${t.description}`);
if (injection.length) securityFlags.push(CS.injectionFlag(injection));
securityFlags.push(...(doc.warnings || []));

const team = CS.chooseTeam(q);
const alerts = CS.findAlerts(ticket, customer, q);
const reply = { text: doc.reply, sources: doc.sources, answered: doc.answered };
const reasons = CS.reviewReasons(q, customer, reply, aiFailed, securityFlags);
if (String(cfg.docs_auto_answer) !== 'true') reasons.push('auto-answer is switched off');
const autoSend = reasons.length === 0;

const triage = [
  `• Category: ${q.category} · Priority: ${q.priority} · Team: ${team} (confidence ${Math.round(Number(q.confidence || 0) * 100)}%)`,
  `• Language: ${q.language} · Sentiment: ${q.sentiment} · Sensitive action: ${q.sensitiveAction}`,
  `• Customer: ${customer.name} (${t.requester_email}) · ${String(t.tier).toUpperCase()} · health ${t.health_score}`,
  `• Summary: ${(classified && classified.summary) || ''}`,
].join('\n');

const note = autoSend
  ? CS.autoSentNote(lang, doc.sources, triage)
  : CS.reviewNote(lang, reasons, reply, { details: triage, missingInfo: doc.missing_info });

const tags = ['ai_processed', `ai_${q.category}`, `ai_${q.sentiment}`, `ai_lang_${q.language}`,
  ...(t.tier === 'vip' ? ['vip'] : []), autoSend ? 'ai_docs_answered' : (doc.answered ? 'ai_docs_draft' : 'ai_docs_no_answer')];
const groupId = JSON.parse(cfg.zendesk_group_map_json || '{}')[team];
const zendesk_body = { ticket: {
  priority: q.priority,
  ...(groupId ? { group_id: groupId } : {}),
  additional_tags: tags,

  comment: autoSend ? { body: doc.reply, public: true } : { body: note, public: false },
  ...(autoSend ? { status: 'pending' } : {}),
} };

const ownerId = JSON.parse(cfg.hubspot_owner_map_json || '{}')[team];
const hubspotPriority = JSON.parse(cfg.hubspot_priority_map_json || '{}')[q.priority];
const hubspot_update = { properties: { hs_ticket_priority: hubspotPriority, ...(ownerId ? { hubspot_owner_id: ownerId } : {}) } };
const hubspot_note = {
  properties: {
    hs_timestamp: new Date().toISOString(),
    hs_note_body: (autoSend ? `${CS.approvedReplyNote(lang, doc.reply)}\n\n${note}` : note).replace(/\n/g, '<br>'),
  },
  associations: [{ to: { id: t.ticket_id }, types: [{ associationCategory: 'HUBSPOT_DEFINED', associationTypeId: 228 }] }],
};

return [{ json: {
  source: t.source,
  ticket_id: t.ticket_id,
  team,
  auto_send: autoSend,
  review_reasons: reasons,
  security_flags: securityFlags,
  alert: alerts.length > 0,
  slack_text: `🚨 *${alerts.join(' · ')}*\n*${t.subject}*\n${(classified && classified.summary) || ''}\nPriority: *${q.priority}* · Team: ${team}\n<${t.ticket_url}|Open ticket #${t.ticket_id} (${t.source})>`,
  knowledge_gap: !doc.answered,
  gap_row: { source: t.source, ticket_id: t.ticket_id, category: q.category, question: `${t.subject} — ${t.description}`.slice(0, 2000), missing_info: doc.missing_info },
  zendesk_body, hubspot_update, hubspot_note,
} }];
