import fs from "fs";
import path from "path";

export const RUNTIME_DIRECTORY_ENTRY_LIMIT = 50;

type RuntimeDirectoryRetentionOptions = {
  limit?: number;
  protectedPaths?: string[];
};

export function ensureRetainedRuntimeDirectory(
  rootDir: string,
  childDir: string,
  options: RuntimeDirectoryRetentionOptions = {},
): void {
  fs.mkdirSync(childDir, { recursive: true });
  try {
    pruneRuntimeDirectory(rootDir, {
      ...options,
      protectedPaths: [...(options.protectedPaths ?? []), childDir],
    });
  } catch {
    // Retention is best-effort. A cleanup failure must not abort an active run.
  }
}

export function pruneRuntimeDirectory(
  rootDir: string,
  options: RuntimeDirectoryRetentionOptions = {},
): string[] {
  const limit = normalizeLimit(options.limit);
  if (!fs.existsSync(rootDir)) {
    return [];
  }

  const protectedPaths = new Set(
    (options.protectedPaths ?? []).map(item => path.resolve(item)),
  );
  let directoryEntries: fs.Dirent[];
  try {
    directoryEntries = fs.readdirSync(rootDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const entries = directoryEntries
    .map((entry) => {
      const fullPath = path.join(rootDir, entry.name);
      try {
        const stat = fs.statSync(fullPath, { throwIfNoEntry: false });
        return stat
          ? {
              fullPath,
              modifiedAt: stat.mtimeMs,
            }
          : null;
      } catch {
        return null;
      }
    })
    .filter((entry): entry is { fullPath: string; modifiedAt: number } => Boolean(entry))
    .sort((left, right) => left.modifiedAt - right.modifiedAt
      || left.fullPath.localeCompare(right.fullPath));

  let remaining = entries.length;
  const removed: string[] = [];
  for (const entry of entries) {
    if (remaining <= limit) {
      break;
    }
    if (protectedPaths.has(path.resolve(entry.fullPath))) {
      continue;
    }
    try {
      fs.rmSync(entry.fullPath, { recursive: true, force: true });
      removed.push(entry.fullPath);
      remaining -= 1;
    } catch {
      // Continue with the next oldest entry so one locked directory cannot
      // prevent the rest of the retention pass from completing.
    }
  }
  return removed;
}

function normalizeLimit(value: number | undefined): number {
  if (value === undefined) {
    return RUNTIME_DIRECTORY_ENTRY_LIMIT;
  }
  if (!Number.isFinite(value)) {
    return RUNTIME_DIRECTORY_ENTRY_LIMIT;
  }
  return Math.max(0, Math.trunc(value));
}
