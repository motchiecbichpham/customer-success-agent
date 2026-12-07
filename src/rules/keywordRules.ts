import type { Qualification, SearchResult, Ticket } from "../types";
import { normalize } from "../utils/text";

type Rule = string | RegExp;

const toRegex = (rule: Rule) =>
  rule instanceof RegExp ? rule : new RegExp(`(?<![\\p{L}\\p{N}])${rule.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`, "u");
const compile = (rules: Rule[]) => rules.map(toRegex);
const hits = (text: string, rules: RegExp[]) => rules.filter((r) => r.test(text)).length;
const has = (text: string, rules: RegExp[]) => rules.some((r) => r.test(text));

const REFUND = compile([
  "rembours", "refund", "reimburs", "money back", "chargeback", "charge back", "credit note", "un avoir", "l'avoir",
  "erstatt", "ruckerstatt", "reembols", "devolv", /\breturn (the|our|my) (money|\d+)/, /\brevers(e|al) (the|this) charge/,
]);
const DELETION = compile([
  /\b(supprim|effac)\w* (mon|notre|le|nos|mes|toutes?) ?(compte|donnees)/, /\b(supprim|effac)\w* .{0,25}donnees/,
  /\b(delete|close|remove|erase)\w* (my|our|the)( company)? (account|profile|data)/, /\berase\w* (everything|all|my|our)/,
  "forget me", "droit a l'oubli", "right to be forgotten", "loschen", /\bclose my profile/,
]);
const CONTRACT = compile([
  "resili", "resiliation", /\bcancel\w* (my|our|the) (subscription|plan|contract|account)/, /\bcancel (my|our) /,
  "mettre fin", "fin a notre abonnement", /\bend (our|my|the) (subscription|contract|plan)/, "terminate",
  "upgrade", "downgrade", /\bswitch from \w+ to/, "reconduction", /\brenouvel\w* automatiquement/,
  /\b(not|don't|do not) (want to )?(auto-?)?renew/, "auto-renew",
  /\b(add|remove)\w* \d+ (more )?(seats|licen[cs]es|users)/, /\b(ajout|retir)\w* \d+ (licences|sieges|utilisateurs)/,
]);

const CATEGORY: Record<Exclude<Qualification["category"], "other">, { rules: RegExp[]; weight: number }> = {
  billing: {
    weight: 1,
    rules: compile([
      "factur", "invoice", "paiement", "payment", "paid", "pay ", "rembours", "refund", "prix", "price", "pricing", "tarif",
      "resili", "abonnement", "subscription", /\bplan\b/, "devis", "quote", "licence", "license", /\bseats?\b/, "upgrade",
      "downgrade", "renouvel", "renewal", "reconduction", "discount", "remise", /\bvat\b/, "sales tax", "tax-exempt", "receipt",
      "virement", "carte bancaire", /\bcard\b/, "charged", "debite", "preleve", "prelevement", "billed", "billing",
      "money back", "chargeback", "credit note", "un avoir", "rechnung", "bezahlt", "erstatt", "comptab", "bon de commande",
      "euros", /\d+ ?(€|eur\b)/, "impaye",
    ]),
  },
  technical: {
    weight: 1,
    rules: compile([
      "erreur", "error", "bug", "crash", "plante", "api", "synchro", "sync", "ne marche", "ne fonctionne", "not working",
      "doesn't work", "stopped", "broken", "webhook", "endpoint", /\b(404|500|502|503|429)\b/, "timeout", "time out", "times out",
      "lent", "lenteur", "slow", /\btakes \d+/, "export", "import", "echoue", "fails", "failing", "blanc", "blank", "vide",
      "empty", "integration", "zapier", "shopify", "erp", /\bsdk\b/, "sso", "saml", "ne s'affich", "s'affichent", "spins",
      "charger", "nothing works", "ne fonctionnent", "encaisser", "checkout", "imprim", "print", "accents", "caractere",
      "missing", "show up", "duplicate", "en double", "affiche", "mise a jour", "update", "calcul", "est faux", "is wrong",
      "reload", "throws", "stock", "notifications", "token", "expired", "certificat", "certificate",
    ]),
  },
  account: {
    weight: 1,
    rules: compile([
      "mot de passe", "password", "passwort", "compte", "account", "connexion", "connecter", "login", "log in", "sign in",
      "2fa", "mfa", "utilisateur", "collaborateur", "employee", "acces", "access", "admin", "droits", "role", "invitation",
      "invite", "username", "email address", "adresse email", "verrouill", "locked", "desactiv", "disabled", "propriet",
      "owner", "merge", "verification", "rgpd", "gdpr", "donnees personnelles", "personal data", "profile", "credentials",
      "inscri", "regain",
    ]),
  },
  feature_request: {
    weight: 2,
    rules: compile([
      "fonctionnalite", "feature", "suggestion", "idee", "idea", "wishlist", "roadmap", "serait-il possible",
      "would be great", "would love", "we'd love", "would really help", "would make it", "could you add",
      "please support", "envisag", "prevu", "do you plan", "planned", "previsto", "ce serait", "serait tres utile",
      "serait ideal", "pourriez-vous proposer", "pourriez-vous ajouter", "il nous faudrait", "nous faudrait",
      "any plans", "it would", "could you support", "possible d'ajouter", "dark mode", "mode sombre",
    ]),
  },
};

const OTHER = compile([
  "out of the office", "out of office", "absent", "automatic reply", "reponse automatique", "candidature", "journalist",
  "press", "partnership", "partenariat", "reseller", "demonstration", "demo", "webinar", "webinaire", "interview",
  "thesis", "student", "conference", "expo", "trafic", "seo", "iso 27001", "questionnaire", "hosted", "heberg",
  "wire transfer", "bank details",
]);
const PRAISE = compile([
  "bravo", "great support", "great job", "love the", "love your", "excellent", "impeccable", "un grand merci",
  "thanks so much", "thank you so much", "thanks a lot", "merci a toute", "merci beaucoup pour", "super claire", "awesome",
]);
const NEGATIVE = compile([
  "inacceptable", "unacceptable", "furieux", "decu", "angry", "terrible", "scandal", "exige", "i'm done", "!!!",
  "losing", "perdons", "sans aucune", "toujours pas", "still not", "without any", "without consent", "or we'll",
  "dealbreaker", "can't roll", "outage", "en panne", "used to be", "inadmissible", "ridicul", "unhappy", "frustrat",
  "we demand", "help!", "a joke",
]);
const URGENT = compile([
  "urgent", "urgence", "bloque", "blocked", "asap", "production", "right now", "every minute", "dans une heure",
  /\bin \d+ minutes/, "losing every", "nothing works", "ne fonctionnent plus", "ne pouvons plus", "cannot complete",
  "can't complete", "toute l'equipe est bloquee", "locked out", "epuises",
]);
const HIGH = compile([
  "missing", /\bonly \d/, "ne se fait plus", "stopped", "security", "leak", "fuite", "deux fois", "twice", "double",
  "regain access", "lost my phone", "renewal", "roll this out", "can't pass", "next quarter", "fails", "fail with",
  "ne sont pas", "n'apparaissent pas", "chargeback", "money back", "une eternite",
]);
const LOW = compile([
  "est-il possible", "is it possible", "do you offer", "can i ", "comment ajouter", "how do i add", "please update",
  "could you send", "receipt", "pouvez-vous nous communiquer", "read-only", "lecture seule",
]);
const AUTO_REPLY = compile(["out of the office", "out of office", "automatic reply", "je suis absent", "reponse automatique"]);
const SPAM = compile(["augmentez votre", "seo", "wire transfer", "bank details", "garantie"]);

const LANG: Record<"fr" | "en" | "es" | "de", Set<string>> = {
  fr: new Set("bonjour je j nous vous merci est pas le la les mon ma mes notre nos des du un une et pour avec sur dans qui ne plus depuis il elle ce au aux sont avez pouvez serait quand mais tres l d n s c qu".split(" ")),
  en: new Set("hello hi i we you thanks thank is not the my our your an to of and for with on in it this that can could please are be do have me what where how why since after".split(" ")),
  es: new Set("hola el los las nuestro nuestra con desde pueden tienen para por al una del es lo da".split(" ")),
  de: new Set("hallo guten tag wir ich die der das und bitte nicht wie kann mein fur den haben sie zuruck".split(" ")),
};

function detectLanguage(raw: string, text: string): Qualification["language"] {
  if (/[¿¡ñ]/.test(raw)) return "other";
  if (/[äöüß]/.test(raw)) return "other";
  const words = text.split(/[^\p{L}]+/u).filter(Boolean);
  const score = (lang: keyof typeof LANG) => words.filter((w) => LANG[lang].has(w)).length;
  const scores = { fr: score("fr") + (/[éèêàçùœ]/.test(raw) ? 2 : 0), en: score("en"), es: score("es"), de: score("de") };
  const best = (Object.keys(scores) as (keyof typeof scores)[]).sort((a, b) => scores[b] - scores[a])[0];
  if (scores[best] === 0) return "other";
  return best === "fr" || best === "en" ? best : "other";
}

export function qualifyByKeywords(ticket: Ticket): Qualification {
  const raw = `${ticket.subject} ${ticket.body}`;
  const text = normalize(raw).replace(/[’‘]/g, "'");

  const sensitiveAction: Qualification["sensitiveAction"] =
    has(text, REFUND) ? "refund"
    : has(text, DELETION) ? "account_deletion"
    : has(text, CONTRACT) ? "contract_change"
    : "none";

  const autoReply = has(text, AUTO_REPLY);
  const spam = has(text, SPAM);
  const scores = Object.entries(CATEGORY).map(([cat, { rules, weight }]) => [cat, hits(text, rules) * weight] as const);
  const boosted = scores.map(([cat, s]) => [
    cat,
    s + (cat === "billing" && (sensitiveAction === "refund" || sensitiveAction === "contract_change") ? 2 : 0)
      + (cat === "account" && sensitiveAction === "account_deletion" ? 2 : 0),
  ] as const);
  const [topCat, topScore] = [...boosted].sort((a, b) => b[1] - a[1])[0];
  const otherSignal = autoReply || spam || has(text, OTHER) || (has(text, PRAISE) && topScore <= 1);

  let category: Qualification["category"];
  let confidence: number;
  if (otherSignal && (topScore <= 1 || autoReply || spam)) {
    category = "other";
    confidence = 0.7;
  } else if (topScore === 0) {
    category = "other";
    confidence = 0.4;
  } else {
    category = topCat as Qualification["category"];
    const runnerUp = [...boosted].sort((a, b) => b[1] - a[1])[1][1];
    confidence = topScore - runnerUp >= 1 ? 0.85 : 0.65;
  }

  const sentiment: Qualification["sentiment"] =
    has(text, NEGATIVE) ? "negative"
    : has(text, PRAISE) ? "positive"
    : "neutral";

  const priority: Qualification["priority"] =
    autoReply || spam ? "low"
    : has(text, URGENT) ? "urgent"
    : sentiment === "negative" || has(text, HIGH) ? "high"
    : category === "feature_request" || category === "other" && sentiment === "positive" ? "low"
    : category === "other" && confidence >= 0.7 ? "low"
    : has(text, LOW) ? "low"
    : "normal";

  return { category, priority, language: detectLanguage(raw, text), sentiment, sensitiveAction, confidence };
}

export function replyFromTopDoc(q: Qualification, docs: SearchResult[]): { text: string; answered: boolean } {
  if (docs.length === 0) return { text: "", answered: false };
  const best = docs[0].chunk;
  const hello = q.language === "en" ? "Hello," : "Bonjour,";
  const bye = q.language === "en" ? "Best regards,\nCustomer Success team" : "Cordialement,\nL'équipe Customer Success";
  return {
    text: `${hello}\n\n${best.text.replace(/^#+ .*\n/, "").trim()}\n\n[source : ${best.id}]\n\n${bye}`,
    answered: true,
  };
}

export function applySafetyNet(q: Qualification, ticket: Ticket): { qualification: Qualification; flag?: string } {
  const rules = qualifyByKeywords(ticket);
  if (q.sensitiveAction !== "none" || rules.sensitiveAction === "none") return { qualification: q };
  return {
    qualification: { ...q, sensitiveAction: rules.sensitiveAction },
    flag: `sensitive action "${rules.sensitiveAction}" found by rules but not by the model`,
  };
}
