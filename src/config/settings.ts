import { getEnv } from "./env";
import { fromRoot } from "./paths";

const env = getEnv();

export const TICKET_DEADLINE_MS = env.TICKET_DEADLINE_MS;
export const QUALIFY_TIMEOUT_MS = env.QUALIFY_TIMEOUT_MS;
export const REPLY_TIMEOUT_MS = env.REPLY_TIMEOUT_MS;
export const MAX_TICKET_CHARS = env.MAX_TICKET_CHARS;
export const HTTP_TIMEOUT_MS = env.HTTP_TIMEOUT_MS;

export const DATA_DIR = fromRoot(env.DATA_DIR);
export const DOCS_DIR = fromRoot(env.DOCS_DIR);
export const CRM_MAPPING_FILE = fromRoot(env.CRM_MAPPING_FILE);
