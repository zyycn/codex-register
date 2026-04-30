import { useAuthStore } from "@/stores/auth";

export function withAuthToken(url: string): string {
  const token = String(useAuthStore().token || "").trim();
  if (!token) {
    return url;
  }

  const separator = url.includes("?") ? "&" : "?";
  return `${url}${separator}token=${encodeURIComponent(token)}`;
}
