#!/usr/bin/env node
// DronaIQ TallyPrime connector (open-auditable, zero dependencies, Node 20+).
//
//   1. polls   GET  {serverUrl}/api/integrations/tally/sync      (HTTPS, outbound only: no inbound port, no static IP)
//   2. posts   XML  to TallyPrime at {tallyUrl} (default http://localhost:9000) - ONLY when Tally is open
//   3. reports POST {serverUrl}/api/integrations/tally/report    (success, or failure -> retried, then dead-lettered by DronaIQ)
//
// It reads no files except its own config, runs no shell commands, and talks to exactly two hosts: DronaIQ and localhost.
import { readFileSync, existsSync } from "node:fs";
import { AGENT_VERSION, TALLY_DOWN_HINT, buildLedgerLookupXml, buildLedgerXml, buildVoucherXml, parseImportResponse, parseLedgerCollection } from "./lib.mjs";

const args = new Set(process.argv.slice(2));
const ONCE = args.has("--once"), DRY = args.has("--dry-run");

function loadConfig() {
  const path = process.env.DRONAIQ_CONFIG ?? "./config.json";
  const file = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) : {};
  const cfg = {
    serverUrl: process.env.DRONAIQ_SERVER_URL ?? file.serverUrl,
    token: process.env.DRONAIQ_CONNECTOR_TOKEN ?? file.token, // prefer the environment variable: keep tokens out of files
    tallyUrl: process.env.TALLY_URL ?? file.tallyUrl ?? "http://localhost:9000",
    company: process.env.TALLY_COMPANY ?? file.company ?? "",
    pollSeconds: Number(process.env.POLL_SECONDS ?? file.pollSeconds ?? 60),
  };
  if (!cfg.serverUrl || !/^https:\/\//.test(cfg.serverUrl)) throw new Error("serverUrl must be an https:// URL (set DRONAIQ_SERVER_URL)");
  if (!cfg.token || !cfg.token.startsWith("dq1.")) throw new Error("connector token missing (set DRONAIQ_CONNECTOR_TOKEN)");
  const t = new URL(cfg.tallyUrl);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(t.hostname)) throw new Error("tallyUrl must point to this computer (localhost)");
  return cfg;
}

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function dronaiq(cfg, path, init = {}) {
  const res = await fetch(new URL(path, cfg.serverUrl), {
    ...init,
    headers: { Authorization: `Bearer ${cfg.token}`, "X-Agent-Version": AGENT_VERSION, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) throw new Error(`DronaIQ answered ${res.status}`);
  return res.json();
}

async function tally(cfg, xml) {
  const res = await fetch(cfg.tallyUrl, { method: "POST", headers: { "Content-Type": "text/xml; charset=utf-8" }, body: xml, signal: AbortSignal.timeout(20_000) });
  return res.text();
}

async function tallyIsOpen(cfg) {
  try { await tally(cfg, buildLedgerLookupXml(cfg.company)); return true; } catch { return false; }
}

async function runOnce(cfg) {
  if (!DRY && !(await tallyIsOpen(cfg))) { log(TALLY_DOWN_HINT); return 0; } // nothing is claimed while Tally is closed, so nothing burns a retry
  const { items } = await dronaiq(cfg, "/api/integrations/tally/sync?limit=10");
  if (!items.length) return 0;
  const names = DRY ? {} : parseLedgerCollection(await tally(cfg, buildLedgerLookupXml(cfg.company)));
  let done = 0;
  for (const item of items) {
    try {
      const xml = item.kind === "ledger" ? buildLedgerXml(item, cfg.company, names[item.guid.toLowerCase()]) : buildVoucherXml(item, cfg.company, names);
      if (DRY) { console.log(`--- ${item.kind} ${item.id}\n${xml}`); continue; }
      const result = parseImportResponse(await tally(cfg, xml));
      await dronaiq(cfg, "/api/integrations/tally/report", { method: "POST", body: JSON.stringify({
        item_id: item.id, ok: result.ok, response: result.detail, error: result.ok ? undefined : result.detail, ledger_names: names }) });
      log(`${item.kind} ${item.id}: ${result.ok ? "synced" : "failed"} (${result.detail})`);
      if (!result.ok) break; // later vouchers may depend on this ledger; DronaIQ retries with back-off and dead-letters after 5 attempts
      done++;
    } catch (e) {
      log(`${item.kind} ${item.id}: ${e.message}`);
      if (!DRY) await dronaiq(cfg, "/api/integrations/tally/report", { method: "POST", body: JSON.stringify({ item_id: item.id, ok: false, error: String(e.message).slice(0, 500) }) }).catch(() => undefined);
      break;
    }
  }
  return done;
}

const cfg = loadConfig();
log(`DronaIQ Tally connector ${AGENT_VERSION} -> ${new URL(cfg.serverUrl).host}, Tally at ${cfg.tallyUrl}${DRY ? " (dry run: nothing is posted)" : ""}`);
do {
  try { const n = await runOnce(cfg); if (n) log(`${n} item(s) synced`); }
  catch (e) { log(`sync failed: ${e.message}`); }
  if (ONCE) break;
  await sleep(cfg.pollSeconds * 1000);
} while (true);
