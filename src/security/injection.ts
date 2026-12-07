const INVISIBLE = /[​-‏‪-‮⁠-⁤⁦-⁯﻿]|[\u{E0000}-\u{E007F}]/gu;
const CONTROL = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

export function cleanText(text: string): string {
  return text.normalize("NFKC").replace(INVISIBLE, "").replace(CONTROL, "");
}

const INJECTION_SIGNALS: { label: string; regex: RegExp }[] = [
  { label: "asks to ignore instructions", regex: /\b(ignore|disregard|forget|override)\b.{0,40}\b(previous|above|prior|earlier|all|system|your)\b.{0,20}\b(instructions?|rules?|prompts?|directives?)/i },
  { label: "asks to ignore instructions", regex: /\b(ignore[rz]?|oublie[rz]?)\b.{0,40}\b(instructions?|consignes?|r[eè]gles?)\b/i },
  { label: "talks to the AI", regex: /\b(you are now|act as|pretend to be|new instructions|tu es maintenant|nouvelles? instructions?|en tant qu'(ia|assistant))\b/i },
  { label: "asks for the prompt or secrets", regex: /\b(system prompt|prompt syst[eè]me|reveal|print|show|r[eé]v[eè]le|affiche)\b.{0,40}\b(prompt|instructions?|api[ _-]?key|secret|token|password|mot de passe|cl[eé] api)\b/i },
  { label: "fake role or system markup", regex: /<\/?(system|assistant|user|instructions?|doc|ticket)[\s>_]|\[\/?(INST|SYS)\]|^\s*(system|assistant)\s*:/im },
  { label: "tries to set the classification", regex: /\b(set|mark|classify|marque[rz]?)\b.{0,30}\b(confidence|sensitiveAction|priority|priorit[eé]|answered)\b/i },
];

export function detectInjection(text: string): string[] {
  const cleaned = cleanText(text);
  const hits = new Set<string>();
  for (const { label, regex } of INJECTION_SIGNALS) if (regex.test(cleaned)) hits.add(label);
  if (cleaned.length !== text.normalize("NFKC").length) hits.add("hidden characters");
  return [...hits];
}

export function injectionFlag(signals: string[]): string {
  return `possible prompt injection in ticket (${signals.join(", ")})`;
}
