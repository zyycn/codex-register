import type { GrokAccountImportInput } from "../domain/grok-account.types";

export function parseGrokAccountsCli(raw: string): {
  items: GrokAccountImportInput[];
  skipped: number;
} {
  const items: GrokAccountImportInput[] = [];
  let skipped = 0;
  for (const rawLine of String(raw || "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) {
      continue;
    }
    const firstSeparator = line.indexOf("----");
    const secondSeparator = firstSeparator >= 0
      ? line.indexOf("----", firstSeparator + 4)
      : -1;
    const email = firstSeparator >= 0 ? line.slice(0, firstSeparator).trim() : "";
    const password = firstSeparator >= 0
      ? line.slice(firstSeparator + 4, secondSeparator >= 0 ? secondSeparator : undefined).trim()
      : "";
    const ssoCookie = secondSeparator >= 0 ? line.slice(secondSeparator + 4).trim() : "";
    if (!isEmail(email) || !password) {
      skipped += 1;
      continue;
    }
    items.push({ email: email.toLowerCase(), password, ssoCookie });
  }
  return { items, skipped };
}

function isEmail(value: unknown): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim().toLowerCase());
}
