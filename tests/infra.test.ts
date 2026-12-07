import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { loadEnv } from "../src/config/env";
import { loadCrmMapping } from "../src/integrations/crm/mapping";
import { requestJson, type FetchFn } from "../src/integrations/http";
import { ZendeskCRM } from "../src/integrations/crm/zendesk";
import { readJson } from "../src/utils/json";

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "cs-infra-"));
const jsonModule = fileURLToPath(new URL("../src/utils/json.ts", import.meta.url));

test("json files: two processes updating the same file lose no write", async () => {
  const file = path.join(tmp(), "counter.json");
  const script = `import { updateJson } from ${JSON.stringify(jsonModule)};
for (let i = 0; i < 40; i++) updateJson(${JSON.stringify(file)}, [], (items) => [...items, i]);`;
  const run = () => new Promise<number>((resolve) => {
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], { stdio: "inherit" });
    child.on("close", (code) => resolve(code ?? 1));
  });
  assert.deepEqual(await Promise.all([run(), run()]), [0, 0]);
  assert.equal(readJson<number[]>(file, []).length, 80);
  assert.ok(!fs.existsSync(`${file}.lock`), "the lock is released");
});

test("env: defaults apply, empty values count as unset, bad values are refused", () => {
  const env = loadEnv({ ANTHROPIC_API_KEY: "", TICKET_DEADLINE_MS: "5000" });
  assert.equal(env.ANTHROPIC_API_KEY, undefined);
  assert.equal(env.TICKET_DEADLINE_MS, 5000);
  assert.equal(env.QUALIFY_TIMEOUT_MS, 60_000);
  assert.equal(env.NOTE_LANGUAGE, "fr");
  assert.throws(() => loadEnv({ TICKET_DEADLINE_MS: "soon" }), /TICKET_DEADLINE_MS/);
  assert.throws(() => loadEnv({ LLM_ENGINE: "gpt" }), /LLM_ENGINE/);
});

test("crm mapping: the example is used when there is no mapping yet; a broken one is refused", () => {
  const dir = tmp();
  assert.equal(loadCrmMapping(path.join(dir, "missing.json")).hubspot.tierProperty, "customer_tier");
  const broken = path.join(dir, "broken.json");
  fs.writeFileSync(broken, JSON.stringify({ zendesk: { groups: { Finance: "not a number" } } }));
  assert.throws(() => loadCrmMapping(broken), /Invalid CRM mapping/);
});

test("http: a response that does not match the schema fails clearly and is not retried", async () => {
  let calls = 0;
  const fn = (async () => { calls++; return new Response(JSON.stringify({ tickets: "nope" }), { status: 200 }); }) as unknown as FetchFn;
  await assert.rejects(requestJson(fn, "https://crm/x", { headers: {}, schema: z.object({ tickets: z.array(z.unknown()) }) }), /unexpected response \(tickets/);
  assert.equal(calls, 1);
});

test("zendesk: an unexpected API answer is an error, not tickets with missing fields", async () => {
  const fn = (async () => new Response(JSON.stringify({ tickets: [{ id: 1 }] }), { status: 200 })) as unknown as FetchFn;
  const zd = new ZendeskCRM("acme", { email: "e", apiToken: "t" }, { groups: {} }, fn);
  await assert.rejects(zd.fetchNewTickets(), /unexpected response/);
});
