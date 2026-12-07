export const checks = {
  zendesk_vip_urgent: {
    ran: ["Normalize Zendesk ticket", "Decide", "Zendesk: update ticket"],
    skipped: ["HubSpot: update ticket", "Save knowledge gap"],
    decide: (d) => [
      [d.source === "zendesk", "source is zendesk"],
      [d.team === "Support N2", `team is Support N2 (got ${d.team})`],
      [d.auto_send === false, "reply is NOT sent automatically (VIP + unhappy)"],
      [d.alert === true, "VIP alert raised"],
      [d.zendesk_body.ticket.comment.public === false, "Zendesk comment is a private note"],
      [d.zendesk_body.ticket.additional_tags.includes("ai_processed"), "tag ai_processed added"],
      [d.knowledge_gap === false, "no knowledge gap"],
    ],
  },
  hubspot_simple_question: {
    ran: ["Read HubSpot event", "Normalize HubSpot ticket", "HubSpot: update ticket", "HubSpot: add note"],
    skipped: ["Zendesk: get ticket", "Zendesk: update ticket", "Save knowledge gap"],
    decide: (d) => [
      [d.source === "hubspot", "source is hubspot"],
      [d.team === "Support N1", `team is Support N1 (got ${d.team})`],
      [d.auto_send === true, "answer approved automatically"],
      [d.alert === false, "no alert"],
      [d.hubspot_update.properties.hs_ticket_priority === "MEDIUM", "HubSpot priority MEDIUM"],
      [d.hubspot_note.associations[0].types[0].associationTypeId === 228, "note attached to the ticket"],
    ],
  },
  zendesk_knowledge_gap: {
    ran: ["Decide", "Zendesk: update ticket", "Save knowledge gap"],
    skipped: ["HubSpot: update ticket"],
    decide: (d) => [
      [d.team === "Product", `team is Product (got ${d.team})`],
      [d.auto_send === false, "not sent (no answer in the docs)"],
      [d.knowledge_gap === true, "saved as knowledge gap"],
      [d.gap_row.ticket_id === "1004", "gap row has the ticket id"],
    ],
  },
  docs_indexing: {
    ran: ["Chunk Text", "Doc Row", "Save chunks", "Doc summary", "Delete old chunk"],
    skipped: [],
    custom: (runData) => {
      const rows = runData["Doc Row"][0].data.main[0].map((i) => i.json);
      return [
        [rows.length >= 2, `${rows.length} chunks built (one per page at least)`],
        [rows.every((r) => r.embedding.length === 1536), "every chunk has a 1536-number embedding"],
        [rows[1].page === 2, "page number kept"],
      ];
    },
  },
};
