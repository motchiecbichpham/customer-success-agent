import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function findProjectRoot(start: string): string {
  for (let dir = start; ; dir = path.dirname(dir)) {
    if (fs.existsSync(path.join(dir, "package.json"))) return dir;
    if (path.dirname(dir) === dir) return process.cwd();
  }
}

export const PROJECT_ROOT = findProjectRoot(path.dirname(fileURLToPath(import.meta.url)));

export const fromRoot = (p: string) => path.resolve(PROJECT_ROOT, p);

export const FIXTURES_DIR = fromRoot("fixtures");
export const CRM_MAPPING_EXAMPLE = fromRoot("config/crm-mapping.example.json");
