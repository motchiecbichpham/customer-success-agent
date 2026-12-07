import { execFileSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { CREDENTIALS, n8nDir } from "./build.mjs";

const CONTAINER = process.env.N8N_CONTAINER ?? "agent-s-n8n-1";
const DB_CONTAINER = process.env.N8N_DB_CONTAINER ?? "agent-s-n8n-db-1";
const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });
const sql = (query) => docker("exec", DB_CONTAINER, "psql", "-U", "n8n", "-d", "n8n", "-t", "-A", "-c", query).trim();

const emptyData = {

  zendesk: {
    grantType: "clientCredentials",
    accessTokenUrl: `https://${process.env.ZENDESK_SUBDOMAIN ?? "summer-25163"}.zendesk.com/oauth/tokens`,
    clientId: process.env.ZENDESK_CLIENT_ID ?? "",
    clientSecret: process.env.ZENDESK_CLIENT_SECRET ?? "",
    scope: process.env.ZENDESK_OAUTH_SCOPE ?? "tickets:read tickets:write users:read organizations:read groups:read",
    authentication: "body",
  },
  hubspot: { appToken: "" },
  claude: { apiKey: "" },
  gemini: { name: "x-goog-api-key", value: "" },
  supabase: { json: JSON.stringify({ headers: { apikey: "", Authorization: "Bearer " } }) },
  gdrive: {},
  hookZendesk: { name: "X-Webhook-Secret", value: crypto.randomBytes(24).toString("hex") },
  hookHubspot: { name: "X-Webhook-Secret", value: crypto.randomBytes(24).toString("hex") },
};

const existing = new Set(sql("select id from credentials_entity").split("\n").filter(Boolean));
const missing = Object.entries(CREDENTIALS).filter(([, c]) => !existing.has(c.id));
if (missing.length) {
  const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "cs-agent-")), "credentials.json");
  fs.writeFileSync(tmp, JSON.stringify(missing.map(([key, c]) => ({ ...c, data: emptyData[key] }))));
  docker("cp", tmp, `${CONTAINER}:/tmp/cs-agent-credentials.json`);
  docker("exec", CONTAINER, "n8n", "import:credentials", "--input=/tmp/cs-agent-credentials.json");
  docker("exec", "-u", "root", CONTAINER, "rm", "/tmp/cs-agent-credentials.json");
  fs.rmSync(tmp);
}
console.log(`Credentials: ${missing.length} created, ${Object.keys(CREDENTIALS).length - missing.length} already there`);

for (const file of ["cs-agent-triage.json", "cs-agent-docs-indexing.json"]) {
  const wf = JSON.parse(fs.readFileSync(path.join(n8nDir, "workflows", file), "utf8"));
  const already = sql(`select count(*) from workflow_entity where id = '${wf.id}'`) !== "0";
  docker("cp", path.join(n8nDir, "workflows", file), `${CONTAINER}:/tmp/${file}`);
  docker("exec", CONTAINER, "n8n", "import:workflow", `--input=/tmp/${file}`);
  console.log(`${already ? "Updated" : "Added"}: ${wf.name} → http://localhost:5678/workflow/${wf.id}`);
}
