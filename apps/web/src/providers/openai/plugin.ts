import { defineProviderUiPlugin } from "@/app/providers/provider-ui-plugin";

import { openAiManifest } from "./manifest";
import { openAiRoutes } from "./routes";

export default defineProviderUiPlugin({
  manifest: openAiManifest,
  routes: openAiRoutes,
  navigation: [
    {
      label: "OpenAI 任务",
      to: "/providers/openai",
      icon: "icon-[simple-icons--openai]",
    },
  ],
});
