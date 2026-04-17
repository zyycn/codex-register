import { defineStore } from "pinia";

export type ThemeMode = "light" | "dark";

const STORAGE_KEY = "ui_theme";

function resolveStoredTheme(): ThemeMode {
  if (typeof window === "undefined") {
    return "light";
  }
  const stored = window.localStorage.getItem(STORAGE_KEY);
  return stored === "light" || stored === "dark" ? stored : "light";
}

const getPreferredTheme = (): ThemeMode => {
  if (typeof window === "undefined") {
    return "light";
  }
  return "light";
};

const applyTheme = (theme: ThemeMode) => {
  if (typeof document === "undefined") {
    return;
  }
  document.documentElement.dataset.theme = theme;
  document.documentElement.style.colorScheme = theme;
};

export function applyStoredThemeToDocument(): void {
  applyTheme(resolveStoredTheme());
}

export const useThemeStore = defineStore("theme", {
  state: () => ({
    mode: getPreferredTheme() as ThemeMode,
    ready: false,
  }),
  actions: {
    init() {
      this.mode = resolveStoredTheme();
      applyTheme(this.mode);
      this.ready = true;
    },
    setMode(mode: ThemeMode) {
      this.mode = mode;
      applyTheme(mode);
      if (typeof window !== "undefined") {
        window.localStorage.setItem(STORAGE_KEY, mode);
      }
    },
    toggleMode() {
      this.setMode(this.mode === "dark" ? "light" : "dark");
    },
  },
});
