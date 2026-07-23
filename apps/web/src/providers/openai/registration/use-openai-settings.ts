import { onMounted, readonly, shallowRef } from "vue";

import {
  getIntegrationSettings,
  updateIntegrationSettings,
} from "@/api/settings";
import type { IntegrationSettings } from "@/api/settings/type";

import type { OpenAiSettingsCommand } from "./execution.types";

export function useOpenAiSettings() {
  const settings = shallowRef<IntegrationSettings | null>(null);
  const loading = shallowRef(false);
  const saving = shallowRef(false);
  const error = shallowRef("");

  async function load(): Promise<void> {
    if (loading.value) {
      return;
    }
    loading.value = true;
    error.value = "";
    try {
      settings.value = await getIntegrationSettings("openai");
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "OpenAI 设置读取失败";
    }
    finally {
      loading.value = false;
    }
  }

  async function save(command: OpenAiSettingsCommand): Promise<void> {
    if (saving.value) {
      throw new Error("OpenAI 设置正在保存");
    }
    if (!settings.value) {
      await load();
    }
    if (!settings.value) {
      throw new Error(error.value || "OpenAI 设置尚未就绪");
    }

    saving.value = true;
    error.value = "";
    const next: IntegrationSettings = {
      ...settings.value,
      signupScenario: command.signupScenario,
      agentIdentityEnabled: command.agentIdentityEnabled,
    };
    try {
      await updateIntegrationSettings({ ...next, providerId: "openai" }, "openai");
      settings.value = next;
    }
    catch (cause) {
      error.value = cause instanceof Error ? cause.message : "OpenAI 设置保存失败";
      throw cause;
    }
    finally {
      saving.value = false;
    }
  }

  onMounted(() => {
    void load();
  });

  return {
    settings: readonly(settings),
    loading: readonly(loading),
    saving: readonly(saving),
    error: readonly(error),
    load,
    save,
  };
}
