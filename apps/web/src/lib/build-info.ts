export const APP_BUILD_TIME = "";

export function isDevBuild(): boolean {
  return import.meta.env.DEV;
}

export async function fetchDockerBuildTime(): Promise<string> {
  const response = await fetch("/api/meta", {
    headers: {
      Accept: "application/json",
    },
  });
  if (!response.ok) {
    throw new Error(`Failed to fetch app meta: ${response.status}`);
  }
  const payload = await response.json() as { dockerBuildTime?: unknown };
  return String(payload.dockerBuildTime || "").trim();
}
