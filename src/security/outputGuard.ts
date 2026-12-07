import type { SearchResult } from "../types";
import { MAX_REPLY_CHARS } from "../config/constants";
import { redactSecrets } from "./secrets";

export function checkReply(text: string, docs: SearchResult[], ticketText: string): string[] {
  const problems: string[] = [];
  const allowed = new Set(docs.map((d) => d.chunk.id));
  const sourceText = docs.map((d) => d.chunk.text).join("\n");

  const cited = [...text.matchAll(/\[([^\]\s]+\.md#\d+)\]/g)].map((m) => m[1]);
  const unknown = cited.filter((id) => !allowed.has(id));
  if (unknown.length) problems.push(`cites unknown sources: ${unknown.join(", ")}`);

  const urls = text.match(/\bhttps?:\/\/[^\s)\]>"']+/gi) ?? [];
  const foreignUrls = urls.filter((u) => !sourceText.includes(u) && !ticketText.includes(u));
  if (foreignUrls.length) problems.push(`contains links not in the docs: ${foreignUrls.join(", ")}`);

  const emails = text.match(/[\w.+-]+@[\w-]+\.[\w.-]+/g) ?? [];
  const foreignEmails = emails.filter((e) => !sourceText.includes(e) && !ticketText.includes(e));
  if (foreignEmails.length) problems.push(`contains email addresses not in the docs: ${foreignEmails.join(", ")}`);

  if (/<\s*(script|iframe|img|a|form)\b|javascript:/i.test(text)) problems.push("contains HTML or script");

  const { found } = redactSecrets(text);
  if (found.length) problems.push(`contains a secret (${found.join(", ")})`);

  if (text.length > MAX_REPLY_CHARS) problems.push("reply unusually long");
  return problems;
}
