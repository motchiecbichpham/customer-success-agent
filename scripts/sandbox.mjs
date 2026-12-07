import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { build } from "esbuild";

const [command = "worker", ...args] = process.argv.slice(2);
const root = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const entry = path.join(root, "src/cli", `${command}.ts`);
if (!fs.existsSync(entry)) {
  console.error(`Unknown command "${command}" (expected a file in src/cli/)`);
  process.exit(1);
}

const outfile = path.join(root, "dist", `${command}.mjs`);
await build({ entryPoints: [entry], outfile, bundle: true, platform: "node", format: "esm", packages: "external", logLevel: "warning" });

const dataDir = path.resolve(root, process.env.DATA_DIR ?? ".data");
const docsDir = path.resolve(root, process.env.DOCS_DIR ?? "docs/knowledge-base");
fs.mkdirSync(dataDir, { recursive: true });

const readable = [path.join(root, "dist"), path.join(root, "node_modules"), docsDir, dataDir, path.join(root, "fixtures"), path.join(root, "config")];
const readableFiles = [path.join(root, "package.json")];

const nodeArgs = [
  "--permission",
  "--disallow-code-generation-from-strings",
  ...readable.map((dir) => `--allow-fs-read=${dir}/*`),
  ...readableFiles.map((file) => `--allow-fs-read=${file}`),
  `--allow-fs-write=${dataDir}/*`,
  ...(fs.existsSync(path.join(root, ".env")) ? [`--env-file=${path.join(root, ".env")}`] : []),
  outfile,
  ...args,
];
const result = spawnSync(process.execPath, nodeArgs, { stdio: "inherit", cwd: root, env: { ...process.env, DATA_DIR: dataDir, DOCS_DIR: docsDir } });
process.exit(result.status ?? 1);
