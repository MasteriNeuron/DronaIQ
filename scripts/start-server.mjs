/* Starts the DronaIQ production server with the limits that matter on the shared MilesWeb plan, where GateIQ and DronaIQ share ONE
 * account-wide budget: 3 vCPU, 3 GB of memory and 200 running processes (threads count as processes).
 *
 * 1. THREADS. Next.js's native (SWC) layer, sharp/libvips (images) and libuv each start one thread per CPU core they can see. The host has
 *    far more cores than the plan, so an unpinned server opens 200+ threads and the whole account stops ("unable to create thread"; this is
 *    what crashed the first DronaIQ deploy). On Linux the server is started under `taskset` limited to two cores (DQ_CPUS, default 0-1), and
 *    the thread pools are capped: about a dozen threads in all. DQ_CPUS=all turns pinning off. Without taskset the server starts unpinned.
 * 2. MEMORY. Node's heap is capped (DQ_HEAP_MB, default 384) and glibc keeps at most two malloc arenas, so the garbage collector works long
 *    before the shared 3 GB limit. A watchdog checks the server's resident memory every minute and, above DQ_MAX_RSS_MB (default 800),
 *    stops it so the host restarts it with fresh memory instead of letting it push GateIQ into the limit.
 * A value already set in the environment always wins. The same limits as GateIQ's scripts/start-server.mjs, with smaller defaults:
 * DronaIQ is mostly static marketing pages and light database reads.
 */
import { spawn, spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";

/*
 * 3. SETTINGS FILE. Hosts that deploy each release into a new folder (MilesWeb: ~/deploys/<commit>, ~/deploys/current) would lose a
 *    .env file kept in the app folder on every deploy. So the server also reads ~/.dronaiq.env (or DQ_ENV_FILE): one KEY=value per line,
 *    kept in the account's home folder, outside every release. Values set by the host's own environment panel win over the file.
 *    The file holds secrets: keep it chmod 600; it is never part of the repository.
 */
const envFile = process.env.DQ_ENV_FILE || join(homedir(), ".dronaiq.env");
if (existsSync(envFile)) {
  const before = new Set(Object.keys(process.env));
  const saved = { ...process.env };
  process.loadEnvFile(envFile);
  for (const k of before) process.env[k] = saved[k]; // the host's own settings win
  const added = Object.keys(process.env).filter((k) => !before.has(k)).length;
  const mode = statSync(envFile).mode & 0o077;
  console.log(`[start-server] read ${added} settings from ${envFile}${mode ? " (warning: readable by others, run chmod 600)" : ""}`);
}

const require = createRequire(import.meta.url);
const next = require.resolve("next/dist/bin/next");
const heapMb = Number(process.env.DQ_HEAP_MB) || 384;
const env = {
  TOKIO_WORKER_THREADS: "2",
  RAYON_NUM_THREADS: "1",
  UV_THREADPOOL_SIZE: "2",
  MALLOC_ARENA_MAX: "2",
  NEXT_TELEMETRY_DISABLED: "1",
  ...process.env,
  NODE_ENV: "production",
  NODE_OPTIONS: `${process.env.NODE_OPTIONS ?? ""} --max-old-space-size=${heapMb}`.trim(),
};
const cpus = process.env.DQ_CPUS || "0-1";
const linux = process.platform === "linux";
const pinned = linux && cpus !== "all" && spawnSync("taskset", ["-c", cpus, "true"], { stdio: "ignore" }).status === 0;
const port = process.env.PORT || "3000";
const args = [next, "start", "-p", port, ...process.argv.slice(2)];
const child = pinned ? spawn("taskset", ["-c", cpus, process.execPath, ...args], { stdio: "inherit", env }) : spawn(process.execPath, args, { stdio: "inherit", env });
console.log(`[start-server] DronaIQ on port ${port}${pinned ? ` (cores ${cpus})` : ""}, heap ${heapMb} MB`);

/** resident memory (MB) of the server and everything it started */
function residentMb() {
  const r = spawnSync("ps", ["-eo", "pid=,ppid=,rss="], { encoding: "utf8" });
  if (r.status !== 0) return 0;
  const rows = r.stdout.trim().split("\n").map((l) => l.trim().split(/\s+/).map(Number));
  const mine = new Set([child.pid]);
  for (let grew = true; grew; ) {
    grew = false;
    for (const [pid, ppid] of rows) if (mine.has(ppid) && !mine.has(pid)) { mine.add(pid); grew = true; }
  }
  return Math.round(rows.filter(([pid]) => mine.has(pid)).reduce((a, [, , rss]) => a + rss, 0) / 1024);
}
const limitMb = Number(process.env.DQ_MAX_RSS_MB) || 800;
if (linux && limitMb > 0) {
  const timer = setInterval(() => {
    const mb = residentMb();
    if (mb > limitMb) {
      console.error(`[start-server] resident memory ${mb} MB is over ${limitMb} MB: restarting the server`);
      clearInterval(timer);
      child.kill("SIGTERM");
    }
  }, 60_000);
  timer.unref();
}

for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => child.kill(sig));
child.on("exit", (code, signal) => process.exit(code ?? (signal ? 1 : 0)));
