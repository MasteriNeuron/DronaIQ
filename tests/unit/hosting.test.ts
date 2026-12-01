import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const ROOT = process.cwd();
const read = (f: string) => readFileSync(join(ROOT, f), "utf8");

/** DronaIQ shares one MilesWeb account with GateIQ: 3 vCPU, 3 GB, 200 processes (threads count). These keep it inside that budget. */
describe("shared-hosting limits", () => {
  it("starts through the pinned, capped start script, both as npm start and as the startup file", () => {
    expect(JSON.parse(read("package.json")).scripts.start).toBe("node scripts/start-server.mjs");
    expect(read("server.cjs")).toContain('import("./scripts/start-server.mjs")');
    const s = read("scripts/start-server.mjs");
    expect(s).toContain('"taskset"');
    expect(s).toMatch(/DQ_CPUS \|\| "0-1"/);
    expect(s).toMatch(/DQ_HEAP_MB\) \|\| 384/);
    expect(s).toMatch(/DQ_MAX_RSS_MB\) \|\| 800/);
    for (const v of ["TOKIO_WORKER_THREADS", "UV_THREADPOOL_SIZE", "MALLOC_ARENA_MAX"]) expect(s).toContain(v);
  });

  it("reads a settings file kept outside every release (~/.dronaiq.env), and the host's own settings win", () => {
    const s = read("scripts/start-server.mjs");
    expect(s).toContain('process.env.DQ_ENV_FILE || join(homedir(), ".dronaiq.env")');
    expect(s).toContain("process.loadEnvFile(envFile)");
    expect(s).toMatch(/for \(const k of before\) process\.env\[k\] = saved\[k\]/);
  });

  it("never builds on the server: the build runs on GitHub and is published to prod-build by hand", () => {
    expect(existsSync(join(ROOT, ".github/workflows/deploy.yml"))).toBe(false);
    const w = read(".github/workflows/build-for-milesweb.yml");
    expect(w).toMatch(/on:\s*\n\s*workflow_dispatch:/);
    expect(w).toContain("git push -f origin prod-build");
  });

  it("encodes images as WebP only (AVIF costs several times the CPU)", () => {
    expect(read("next.config.ts")).toMatch(/formats: \["image\/webp"\]/);
  });
});
