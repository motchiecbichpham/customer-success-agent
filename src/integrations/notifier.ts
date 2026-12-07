import { SLACK_TIMEOUT_MS } from "../config/constants";
import { log } from "../utils/log";
import { requestJson } from "./http";

export interface Notifier {
  send(message: string): Promise<void>;
}

export class ConsoleAndSlackNotifier implements Notifier {
  constructor(private slackWebhookUrl?: string) {}

  async send(message: string) {
    log.info(`ALERT: ${message}`);
    if (!this.slackWebhookUrl) return;
    await requestJson(fetch, this.slackWebhookUrl, { method: "POST", headers: {}, body: { text: message }, timeoutMs: SLACK_TIMEOUT_MS });
  }
}
