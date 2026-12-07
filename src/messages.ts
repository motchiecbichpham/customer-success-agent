export type NoteLanguage = "fr" | "en";

const MESSAGES = {
  fr: {
    reviewNeeded: "🤖 Agent IA — validation humaine requise",
    autoSent: "🤖 Agent IA — réponse envoyée automatiquement",
    noAnswer: "Aucune réponse trouvée dans la documentation.",
    draft: "Brouillon proposé :",
    sources: "Sources :",
    approvedReply: "✅ Réponse validée par l'agent IA — à envoyer au client :",
  },
  en: {
    reviewNeeded: "🤖 AI agent — human review needed",
    autoSent: "🤖 AI agent — reply sent automatically",
    noAnswer: "No answer found in the documentation.",
    draft: "Suggested draft:",
    sources: "Sources:",
    approvedReply: "✅ Reply approved by the AI agent — to send to the customer:",
  },
} satisfies Record<NoteLanguage, Record<string, string>>;

interface ReplyLike {
  text: string;
  sources: string[];
  answered: boolean;
}

export function reviewNote(
  lang: NoteLanguage,
  reasons: string[],
  reply: ReplyLike | null,
  extra: { details?: string; missingInfo?: string } = {},
): string {
  const m = MESSAGES[lang];
  const header = `${m.reviewNeeded} (${reasons.join("; ")})${extra.details ? `\n${extra.details}` : ""}`;
  if (!reply?.answered) return `${header}\n\n${m.noAnswer}${extra.missingInfo ? ` ${extra.missingInfo}` : ""}`;
  return `${header}\n\n${m.draft}\n\n${reply.text}\n\n${m.sources} ${reply.sources.join(", ")}`;
}

export function autoSentNote(lang: NoteLanguage, sources: string[], details?: string): string {
  const m = MESSAGES[lang];
  return `${m.autoSent}${details ? `\n${details}` : ""}\n\n${m.sources} ${sources.join(", ")}`;
}

export function approvedReplyNote(lang: NoteLanguage, text: string): string {
  return `${MESSAGES[lang].approvedReply}\n\n${text}`;
}
