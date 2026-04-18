import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const repoRoot = path.resolve(new URL("..", import.meta.url).pathname);

test("docker/start.sh keeps container startup minimal", () => {
  const script = fs.readFileSync(path.join(repoRoot, "docker/start.sh"), "utf8");

  assert.match(script, /start_display_runtime/);
  assert.doesNotMatch(script, /start_display_stack/);
  assert.doesNotMatch(script, /spawn_tcp_proxy/);
  assert.doesNotMatch(script, /launchPersistentContext/);
  assert.doesNotMatch(script, /UI_DEBUG_/);
});

test("docker shell entrypoints pass syntax check", () => {
  execFileSync("sh", ["-n", "docker/start.sh", "docker/mcp-debug.sh", "docker/display-stack.sh"], {
    cwd: repoRoot,
    stdio: "pipe",
  });
});

test("docker/mcp-debug.sh exposes stable status output", () => {
  const output = execFileSync("sh", ["docker/mcp-debug.sh", "status"], {
    cwd: repoRoot,
    encoding: "utf8",
    stdio: "pipe",
  });

  assert.match(output, /^run:/m);
  assert.match(output, /^ui:/m);
  assert.match(output, /^takeover:/m);
});
