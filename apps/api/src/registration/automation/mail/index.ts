import type { AutomationConfig, MailProvider, RunLogger } from "../automation.types";

import { CatchMailProvider } from "./catchmail.provider";
import { CFWorkerProvider } from "./cfworker.provider";
import { MemoryMailProvider } from "./memory.provider";
import { MailPoolProvider } from "./mailpool.provider";

export function createMailProvider(config: AutomationConfig, logger: RunLogger | undefined): MailProvider | null {
  const mail = config.mail || ({} as AutomationConfig["mail"]);

  if (!mail.provider) {
    return null;
  }

  if (mail.provider === "cfworker") {
    return new CFWorkerProvider(mail, logger);
  }

  if (mail.provider === "catchmail") {
    return new CatchMailProvider(mail, logger);
  }

  if (mail.provider === "mailpool" || mail.provider === "oauth-mailpool") {
    return new MailPoolProvider(mail, logger);
  }

  if (mail.provider === "memory") {
    return new MemoryMailProvider(mail, logger);
  }

  throw new Error(`Unsupported mail provider: ${mail.provider}`);
}
