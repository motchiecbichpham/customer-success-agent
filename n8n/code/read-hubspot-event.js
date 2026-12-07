const body = $('HubSpot Webhook').first().json.body;
const event = Array.isArray(body) ? body[0] || {} : body || {};
const ticketId = event.objectId ?? event.hs_object_id ?? event.ticket_id;
if (!ticketId) throw new Error('No ticket id in the HubSpot webhook body');

return [{ json: {
  ticket_id: String(ticketId),
  portal_id: String(event.portalId ?? $('Config').first().json.hubspot_portal_id ?? ''),
} }];
