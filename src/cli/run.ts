import path from "node:path";
import { fileURLToPath } from "node:url";
import { errorMessage } from "../utils/errors";

export function runIfMain(meta: ImportMeta, main: () => Promise<number | void>) {
  if (!process.argv[1] || path.resolve(process.argv[1]) !== fileURLToPath(meta.url)) return;
  main().then(
    (code) => { process.exitCode = code ?? 0; },
    (error) => {
      console.error(`❌ ${errorMessage(error)}`);
      process.exitCode = 1;
    },
  );
}
