import fs from "node:fs";
import path from "node:path";

const apiRoot = path.resolve(__dirname, "../..");
const srcRoot = path.join(apiRoot, "src");
const testRoot = path.join(apiRoot, "test");

const oldTopLevelDirectories = [
  "accounts",
  "auth",
  "automation",
  "common",
  "dashboard",
  "database",
  "health",
  "jobs",
  "meta",
  "resources",
  "runs",
  "settings",
  "ui",
];

function listFiles(directory: string): string[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const entryPath = path.join(directory, entry.name);
    return entry.isDirectory() ? listFiles(entryPath) : [entryPath];
  });
}

function relativeImports(source: string): string[] {
  const imports: string[] = [];
  const pattern = /\b(?:import|export)\s+(?:type\s+)?(?:[^"'`;]*?\s+from\s+)?["'](\.[^"']+)["']/g;
  let match: RegExpExecArray | null;

  while ((match = pattern.exec(source)) !== null) {
    imports.push(match[1]);
  }

  return imports;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("API architecture boundaries", () => {
  it("keeps unit and e2e specs out of the test root", () => {
    const flatSpecs = fs.readdirSync(testRoot, { withFileTypes: true })
      .filter((entry) => entry.isFile() && /(?:\.e2e-spec|\.spec)\.ts$/.test(entry.name))
      .map((entry) => entry.name);

    expect(flatSpecs).toEqual([]);
  });

  it("mirrors source directories for unit specs and keeps e2e specs under test/e2e", () => {
    const specFiles = listFiles(testRoot)
      .filter((file) => /(?:\.e2e-spec|\.spec)\.ts$/.test(file));
    const misplacedE2e = specFiles
      .filter((file) => file.endsWith(".e2e-spec.ts"))
      .filter((file) => path.relative(testRoot, file).split(path.sep)[0] !== "e2e")
      .map((file) => path.relative(testRoot, file));
    const misplacedUnit = specFiles
      .filter((file) => file.endsWith(".spec.ts") && !file.endsWith(".e2e-spec.ts"))
      .filter((file) => {
        const relative = path.relative(testRoot, file);
        const [topLevel] = relative.split(path.sep);
        if (topLevel === "architecture") {
          return false;
        }
        return !fs.existsSync(path.join(srcRoot, path.dirname(relative)));
      })
      .map((file) => path.relative(testRoot, file));

    expect(misplacedE2e).toEqual([]);
    expect(misplacedUnit).toEqual([]);
  });

  it("does not hardcode provider ids in the core create-job DTO", () => {
    const providerRoot = path.join(srcRoot, "providers");
    const providerIds = fs.readdirSync(providerRoot, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    const dtoSource = fs.readFileSync(
      path.join(srcRoot, "registration/jobs/dto/create-job.dto.ts"),
      "utf8",
    );
    const hardcodedProviderIds = providerIds.filter((providerId) =>
      new RegExp(`["']${escapeRegExp(providerId)}["']`).test(dtoSource));

    expect(hardcodedProviderIds).toEqual([]);
  });

  it("does not recreate legacy source directories", () => {
    const currentDirectories = new Set(
      fs.readdirSync(srcRoot, { withFileTypes: true })
        .filter((entry) => entry.isDirectory())
        .map((entry) => entry.name),
    );
    const recreatedDirectories = oldTopLevelDirectories.filter((directory) => currentDirectories.has(directory));

    expect(recreatedDirectories).toEqual([]);
  });

  it("prevents lower layers from importing HTTP composition layers", () => {
    const forbiddenTargets: Record<string, Set<string>> = {
      administration: new Set(["app"]),
      registration: new Set(["administration", "app"]),
      providers: new Set(["administration", "app"]),
      integrations: new Set(["administration", "app"]),
      platform: new Set(["administration", "app"]),
    };
    const violations: string[] = [];

    for (const [sourceLayer, forbiddenLayers] of Object.entries(forbiddenTargets)) {
      const sourceDirectory = path.join(srcRoot, sourceLayer);

      for (const sourceFile of listFiles(sourceDirectory).filter((file) => file.endsWith(".ts"))) {
        const source = fs.readFileSync(sourceFile, "utf8");

        for (const specifier of relativeImports(source)) {
          const resolved = path.resolve(path.dirname(sourceFile), specifier);
          const relativeTarget = path.relative(srcRoot, resolved);
          const targetLayer = relativeTarget.split(path.sep)[0];

          if (forbiddenLayers.has(targetLayer)) {
            violations.push(`${path.relative(srcRoot, sourceFile)} -> ${specifier}`);
          }
        }
      }
    }

    expect(violations).toEqual([]);
  });
});
