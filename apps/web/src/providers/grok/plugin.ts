import { defineProviderUiPlugin } from "@/app/providers/provider-ui-plugin";

import { grokManifest } from "./manifest";
import { grokRoutes } from "./routes";

export default defineProviderUiPlugin({
  manifest: grokManifest,
  routes: grokRoutes,
  navigation: [
    {
      label: "Grok 任务",
      to: "/providers/grok",
      icon: "icon-[simple-icons--x]",
    },
  ],
});
