import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { checks } from "./checks.mjs";
import { n8nDir } from "./build.mjs";

const CONTAINER = process.env.N8N_CONTAINER ?? "agent-s-n8n-1";
const DB_CONTAINER = process.env.N8N_DB_CONTAINER ?? "agent-s-n8n-db-1";

const docker = (...args) => execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 });

let failed = 0;
try {
  for (const [name, check] of Object.entries(checks)) {
    const file = path.join(n8nDir, ".test", `${name}.json`);
    docker("cp", file, `${CONTAINER}:/tmp/cs-agent-test.json`);
    docker("exec", CONTAINER, "n8n", "import:workflow", "--input=/tmp/cs-agent-test.json");

    let output;
    try {
      output = docker("exec", "-e", "N8N_RUNNERS_BROKER_PORT=5699", "-e", "N8N_PORT=5697", CONTAINER,
        "n8n", "execute", "--id=csAgentTestRun01", "--rawOutput");
    } catch (error) {
      output = String(error.stdout ?? "") + String(error.stderr ?? "");
    }
    const json = JSON.parse(output.slice(output.indexOf("{"), output.lastIndexOf("}") + 1));
    const runData = json.data.resultData.runData;
    const results = [];
    if (json.data.resultData.error) results.push([false, `execution error: ${json.data.resultData.error.message}`]);
    for (const n of check.ran) results.push([n in runData && !runData[n][0].error, `ran: ${n}`]);
    for (const n of check.skipped) results.push([!(n in runData), `skipped: ${n}`]);
    if (check.decide) results.push(...check.decide(runData.Decide[0].data.main[0][0].json));
    if (check.custom) results.push(...check.custom(runData));

    console.log(`\n━━━ ${name} — ${json.status}`);
    console.log(`  nodes run: ${Object.keys(runData).join(" → ")}`);
    for (const [ok, label] of results) {
      console.log(`  ${ok ? "✅" : "❌"} ${label}`);
      if (!ok) failed++;
    }
  }
} finally {
  docker("exec", DB_CONTAINER, "psql", "-U", "n8n", "-d", "n8n", "-q", "-c",
    "delete from execution_entity where \"workflowId\" = 'csAgentTestRun01'; delete from workflow_entity where id = 'csAgentTestRun01';");
}
console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
process.exit(failed ? 1 : 0);
