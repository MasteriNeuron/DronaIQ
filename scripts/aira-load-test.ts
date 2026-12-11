/**
 * Aira load test.
 *
 *   In-process (no database needed): runs the real ask() pipeline - rate limits, moderation, answer cache, engine,
 *   per-school SQLite chat store with batched writes, statistics - for many schools at once, with a simulated
 *   database that answers after DB_MS milliseconds (only cold school packs and safety writes touch it).
 *     npx tsx scripts/aira-load-test.ts --schools 1000 --users 20000 --questions 3 --concurrency 2000
 *
 *   HTTP (against a running server, e.g. staging):
 *     npx tsx scripts/aira-load-test.ts --url https://staging.example.in --slugs demo-cbse,school-two --concurrency 200 --seconds 30
 *
 * Prints throughput and latency percentiles (p50 / p95 / p99 / max).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";

const arg = (k: string, d: string) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1]! : d; };
const pct = (xs: number[], p: number) => xs[Math.min(xs.length - 1, Math.floor((p / 100) * xs.length))]!;
function report(label: string, lat: number[], ms: number, errors: number) {
  lat.sort((a, b) => a - b);
  console.log(`\n${label}`);
  console.log(`  requests ${lat.length.toLocaleString()} in ${(ms / 1000).toFixed(1)} s  ->  ${Math.round(lat.length / (ms / 1000)).toLocaleString()} req/s, errors ${errors}`);
  console.log(`  latency ms  p50 ${pct(lat, 50).toFixed(2)}  p95 ${pct(lat, 95).toFixed(2)}  p99 ${pct(lat, 99).toFixed(2)}  max ${lat.at(-1)!.toFixed(2)}`);
}

const QUESTIONS = ["What is the fee structure?", "What are the admission steps?", "Is school closed tomorrow?", "school timings", "bus facility hai kya",
  "फीस कितनी है?", "Which documents are required?", "When are the examinations?", "What is the phone number?", "Do you have a swimming pool?",
  "age criteria for nursery", "hello", "thank you", "Where is the school?", "What facilities do you have?"];

async function inProcess() {
  const dir = mkdtempSync(join(tmpdir(), "aira-load-"));
  process.env.AIRA_CHAT_DIR = dir;
  process.env.AIRA_SCHOOL_PER_MIN = "1000000";
  const schools = Number(arg("schools", "1000")), users = Number(arg("users", "20000")), perUser = Number(arg("questions", "3"));
  const concurrency = Number(arg("concurrency", "2000")), dbMs = Number(arg("db-ms", "25"));
  const { samplePack } = await import("../lib/aira/sample");
  const { ask, flushStats, airaMemoryStats } = await import("../lib/aira/server");
  const { chatStore } = await import("../lib/aira/chat-store");
  const pack = samplePack();

  // A stand-in for the Supabase client: every query chain resolves after dbMs with sample rows.
  let dbCalls = 0;
  const rows: Record<string, unknown> = {
    school_assistant_facts: pack.facts, school_announcements: pack.notices.map((n) => ({ ...n, show_in_assistant: true })),
    school_calendar_events: pack.events, school_knowledge_chunks: [], school_assistant_settings: null, chatbot_restrictions: [],
  };
  const chain = (table: string): unknown => {
    const result = () => new Promise((r) => setTimeout(() => { dbCalls++; r({ data: rows[table] ?? null, error: null }); }, dbMs));
    const p: Record<string, unknown> = {};
    for (const m of ["select", "eq", "neq", "in", "gte", "lte", "order", "limit", "is", "insert", "update", "upsert"]) p[m] = () => p;
    p.maybeSingle = result; p.single = result; p.then = (res: (v: unknown) => void, rej: (e: unknown) => void) => result().then(res, rej);
    return p;
  };
  const db = { from: (t: string) => chain(t), rpc: async () => { dbCalls++; return { error: null }; } } as never;
  const tenants = Array.from({ length: schools }, () => randomUUID());

  const lat: number[] = [];
  let errors = 0, next = 0;
  const total = users * perUser;
  const t0 = performance.now();
  async function worker() {
    while (next < total) {
      const i = next++;
      const u = i % users;
      const who = { tenantId: tenants[u % schools]!, schoolName: "Drona Public School", viewer: "public" as const, role: "public", userId: null, visitor: `${u}`.padStart(64, "0"), scope: "public_website" as const };
      // a real request arrives as network I/O: yield to the event loop like a server does (lets timers and writes run)
      await new Promise((r) => setImmediate(r));
      const s = performance.now();
      try { await ask(who, { question: QUESTIONS[i % QUESTIONS.length], language: "en" }, db); lat.push(performance.now() - s); }
      catch { errors++; }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, worker));
  const ms = performance.now() - t0;
  chatStore.flushAll();
  report(`In-process: ${schools.toLocaleString()} schools, ${users.toLocaleString()} visitors, ${perUser} questions each, ${concurrency} at once, simulated DB ${dbMs} ms`, lat, ms, errors);
  // second pass: every school's pack is now warm, as on a running server
  const lat2: number[] = []; next = 0; let errors2 = 0;
  const t1 = performance.now();
  async function warm() {
    while (next < total) {
      const i = next++; const u = i % users;
      const who = { tenantId: tenants[u % schools]!, schoolName: "Drona Public School", viewer: "public" as const, role: "public", userId: null, visitor: `w${u}`.padStart(64, "0"), scope: "public_website" as const };
      await new Promise((r) => setImmediate(r));
      const s = performance.now();
      try { await ask(who, { question: QUESTIONS[(i * 7) % QUESTIONS.length], language: "en" }, db); lat2.push(performance.now() - s); } catch { errors2++; }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, warm));
  report("Warm caches (steady state)", lat2, performance.now() - t1, errors2);
  chatStore.flushAll();
  (globalThis as { gc?: () => void }).gc?.();
  const mem = process.memoryUsage();
  console.log(`  database round trips: ${dbCalls.toLocaleString()} for ${(total * 2).toLocaleString()} questions; open chat files ${chatStore.openCount()}; memory ${(mem.rss / 1048576).toFixed(0)} MB (JS heap ${(mem.heapUsed / 1048576).toFixed(0)} MB)`);
  console.log("  in-memory", airaMemoryStats());
  if (process.env.HEAPSNAP) (await import("node:v8")).writeHeapSnapshot(process.env.HEAPSNAP);
  await flushStats(db);
  chatStore.closeAll();
  rmSync(dir, { recursive: true, force: true });
}

async function http(url: string) {
  const slugs = arg("slugs", "demo-cbse").split(","), concurrency = Number(arg("concurrency", "100")), seconds = Number(arg("seconds", "20"));
  const end = Date.now() + seconds * 1000;
  const lat: number[] = []; let errors = 0, n = 0;
  const status: Record<number, number> = {};
  async function worker() {
    const cookie = `aira_vid=${randomUUID()}`;
    while (Date.now() < end) {
      const i = n++;
      const s = performance.now();
      try {
        const res = await fetch(`${url.replace(/\/$/, "")}/api/v1/aira/public/ask`, { method: "POST", headers: { "content-type": "application/json", cookie, origin: url }, body: JSON.stringify({ tenant_slug: slugs[i % slugs.length], question: QUESTIONS[i % QUESTIONS.length] }) });
        status[res.status] = (status[res.status] ?? 0) + 1;
        await res.arrayBuffer();
        if (res.ok) lat.push(performance.now() - s); else errors++;
      } catch { errors++; }
    }
  }
  const t0 = performance.now();
  await Promise.all(Array.from({ length: concurrency }, worker));
  report(`HTTP ${url}: ${concurrency} concurrent visitors for ${seconds} s`, lat.length ? lat : [0], performance.now() - t0, errors);
  console.log("  status codes", status, "(429 = rate limit working as intended: 20 questions/min per visitor, 40/min per IP)");
}

const url = arg("url", "");
void (url ? http(url) : inProcess()).then(() => process.exit(0));
