import { createApp } from "vue";

import "@fontsource-variable/jetbrains-mono/index.css";
import "@fontsource-variable/manrope/index.css";

import App from "./App.vue";
import { bootstrapApp } from "./app/bootstrap";
import "./styles/index.css";

function syncThemeColor(): void {
  const meta = document.querySelector<HTMLMetaElement>("#theme-color");
  if (!meta) {
    return;
  }
  meta.content = document.documentElement.dataset.theme === "dark"
    ? "#2e3440"
    : "#fbfcfe";
}

const themeObserver = new MutationObserver(syncThemeColor);
themeObserver.observe(document.documentElement, {
  attributes: true,
  attributeFilter: ["data-theme"],
});
syncThemeColor();

const app = createApp(App);

bootstrapApp(app)
  .finally(() => {
    app.mount("#app");
  });
