const cfg = $('Config').first().json;
const t = $('Ticket').first().json;
const hits = $('Search Docs').all().map((i) => i.json).filter((h) => h.content);
const ans = $json.output || {};

const best = hits.length ? Math.max(...hits.map((h) => Number(h.similarity) || 0)) : 0;
const problems = [];
if (!ans.answerable || !ans.answer) problems.push('not found in the product documents');
if (Number(ans.confidence) < Number(cfg.docs_min_confidence)) problems.push(`answer confidence ${ans.confidence}`);
if (best < Number(cfg.docs_min_similarity)) problems.push(`best document match only ${Math.round(best * 100) / 100}`);

const docs = hits.map((h) => ({
  chunk: { id: `${h.doc_name}#${h.page}`, file: h.doc_name, text: h.content, embedding: [] },
  score: Number(h.similarity) || 0,
}));
const warnings = [];
for (const d of docs) {
  const signals = CS.detectInjection(d.chunk.text);
  if (signals.length) warnings.push(`doc ${d.chunk.id} contains a possible prompt injection (${signals.join(', ')})`);
}
if (ans.answer) {
  const problemsInReply = CS.checkReply(ans.answer, docs, `${t.subject}\n${t.description}`);
  warnings.push(...problemsInReply.map((p) => `reply ${p}`));
}

return [{ json: {
  answered: problems.length === 0,
  reply: ans.answer || '',
  sources: (ans.sources || []).map((s) => `${s.doc}${s.page ? `, p.${s.page}` : ''}`),
  best_similarity: best,
  problems,
  warnings,
  missing_info: ans.missing_info || '',
} }];
