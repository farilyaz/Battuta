import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { expect, test } from "vitest";

test("refresh replaces stale results and retains the snapshot on failure", () => {
  const cwd = mkdtempSync(join(tmpdir(), "battuta-"));
  const preload = join(cwd, "catalog.mjs");
  const cli = resolve("src/index.ts");
  const args = ["--import", "tsx", "--import", preload, cli, "search", "iris"];
  const run = (...extra: string[]) => JSON.parse(execFileSync(process.execPath, [...args, ...extra], {
    cwd,
    encoding: "utf8",
  }));
  // Resolve tsx before switching into the isolated catalog directory.
  args[1] = import.meta.resolve("tsx");
  try {
    const serve = (body: unknown, status = 200) => writeFileSync(preload,
      `globalThis.fetch = async () => Response.json(${JSON.stringify(body)}, { status: ${status} });`);
    serve([{ id: "example/iris", sha: "a".repeat(40), private: false, gated: false,
      cardData: { license: ["cc0-1.0"] } }]);
    expect(run().results).toHaveLength(1);
    serve([]);
    const refreshed = run();
    expect(refreshed.results).toEqual([]);
    serve({}, 503);
    expect(spawnSync(process.execPath, args, { cwd }).status).toBe(1);
    expect(run("--cached")).toEqual(refreshed);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
});
