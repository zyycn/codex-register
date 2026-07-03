import type { AutomationConfig } from "../automation.types";
import { grokDriver } from "./grok.driver";
import { openAiChatgptDriver } from "./openai-chatgpt.driver";
import { openAiCodexDriver } from "./openai-codex.driver";
import type { AutomationSourceDriver } from "./types";

const SOURCE_DRIVERS: Record<AutomationConfig["automationSource"], AutomationSourceDriver> = {
  "openai-codex": openAiCodexDriver,
  "openai-chatgpt": openAiChatgptDriver,
  "grok": grokDriver,
};

export function resolveAutomationSourceDriver(config: AutomationConfig): AutomationSourceDriver {
  const driver = SOURCE_DRIVERS[config.automationSource];
  if (!driver) {
    throw new Error(`未找到自动化来源 driver: ${config.automationSource}`);
  }
  return driver;
}
