import { createApp } from "vue";

import App from "./App.vue";
import { bootstrapApp } from "./app/bootstrap";
import "./styles/index.css";

const app = createApp(App);

bootstrapApp(app)
  .finally(() => {
    app.mount("#app");
  });
