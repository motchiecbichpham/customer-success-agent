const SECRET_ENV_VARS = [
  "ANTHROPIC_API_KEY",
  "ANTHROPIC_AUTH_TOKEN",
  "SUPABASE_SERVICE_KEY",
  "SLACK_WEBHOOK_URL",
  "ZENDESK_CLIENT_SECRET",
  "ZENDESK_API_TOKEN",
  "HUBSPOT_ACCESS_TOKEN",
];

const PATTERNS: { kind: string; regex: RegExp; check?: (match: string) => boolean }[] = [
  { kind: "private key", regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g },
  { kind: "API key", regex: /\b(?:sk-ant-[\w-]{20,}|sk-(?:proj-|live_|test_)?[\w-]{20,}|[rp]k_(?:live|test)_[\w]{16,}|AKIA[0-9A-Z]{16}|gh[pousr]_[\w]{30,}|github_pat_[\w]{30,}|xox[abprs]-[\w-]{10,}|pat-(?:na|eu)\d?-[\w-]{20,}|AIza[\w-]{35})\b/g },
  { kind: "webhook URL", regex: /https:\/\/hooks\.slack\.com\/services\/[\w/]+/g },
  { kind: "JWT", regex: /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}\b/g },
  { kind: "bearer token", regex: /\b(Bearer|Basic)\s+[\w\-.~+/]{16,}=*/gi },
  { kind: "password", regex: /\b(?:password|passwd|pwd|mot de passe|mdp)\s*[:=]\s*\S+/gi },
  { kind: "card number", regex: /\b(?:\d[ -]?){13,19}\b/g, check: luhn },
  { kind: "IBAN", regex: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g },
];

export interface Redaction {
  text: string;
  found: string[];
}

export function redactSecrets(text: string): Redaction {
  const found = new Set<string>();
  let out = text;

  const env: Record<string, string | undefined> = typeof process === "undefined" ? {} : process.env;
  for (const name of SECRET_ENV_VARS) {
    const value = env[name];
    if (value && value.length >= 8 && out.includes(value)) {
      out = out.split(value).join(`[REDACTED:${name}]`);
      found.add("internal credential");
    }
  }
  for (const { kind, regex, check } of PATTERNS) {
    out = out.replace(regex, (match) => {
      if (check && !check(match)) return match;
      found.add(kind);
      return `[REDACTED:${kind}]`;
    });
  }
  return { text: out, found: [...found] };
}

export function secretsFlag(kinds: string[]): string {
  return `customer shared secrets (${kinds.join(", ")}), masked: advise rotation`;
}

function luhn(raw: string): boolean {
  const digits = raw.replace(/\D/g, "");
  if (digits.length < 13 || digits.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}
