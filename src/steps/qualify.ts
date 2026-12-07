import type { LLM } from "../llm/llm";
import { QualificationSchema, type Qualification, type Ticket } from "../types";
import { FALLBACK_QUALIFICATION, LLM_OUTPUT_ATTEMPTS } from "../config/constants";
import { QUALIFY_TIMEOUT_MS } from "../config/settings";
import { errorMessage } from "../utils/errors";
import { Deadline, withRetry, withTimeout } from "../utils/retry";

export async function qualifyTicket(
  llm: LLM,
  ticket: Ticket,
  options: { fallback?: LLM; deadline?: Deadline } = {},
): Promise<{ qualification: Qualification; error?: string }> {
  const { fallback, deadline } = options;
  const ask = (model: LLM, label: string) =>
    withTimeout(label, QUALIFY_TIMEOUT_MS, (signal) =>
      withRetry(label, async () => QualificationSchema.parse(await model.qualify(ticket, { signal })), {
        attempts: LLM_OUTPUT_ATTEMPTS,
        deadline,
      }), deadline);

  try {
    return { qualification: await ask(llm, "qualify") };
  } catch (error) {
    const reason = `qualification failed (${errorMessage(error)})`;
    if (!fallback) return { qualification: FALLBACK_QUALIFICATION, error: reason };
    try {
      return { qualification: await ask(fallback, "qualify (fallback)"), error: `${reason}; used fallback rules` };
    } catch (fallbackError) {
      return { qualification: FALLBACK_QUALIFICATION, error: `${reason}; fallback failed too (${errorMessage(fallbackError)})` };
    }
  }
}
