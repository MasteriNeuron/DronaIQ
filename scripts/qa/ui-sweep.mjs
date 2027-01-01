// Opens every school screen a signed-in principal can reach, at desktop and phone width, and reports what is broken.
// It only loads pages (no clicks, no form posts) and refuses any address that is not this computer.
//
//   $env:QA_EMAIL = "principal2@nalanda-demo.dronaiq.in"; $env:QA_PASSWORD = "<the local password>"
//   npm.cmd run qa:ui-sweep                      # everything
//   npm.cmd run qa:ui-sweep -- --only /admin/fees --width mobile
//
// Needs a browser: Playwright's own (npx.cmd playwright install chromium), or Chrome or Edge, which it tries first.
import { chromium } from "@playwright/test";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertLoopbackUrl, findingsFor, pagesFromApp } from "./ui-sweep-lib.mjs";

const args = process.argv.slice(2);
const opt = (name, fallback) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
};

let base;
try {
  base = assertLoopbackUrl(process.env.QA_BASE_URL || "http://localhost:3000");
} catch (e) {
  console.error(e.message);
  process.exit(2);
}
const email = process.env.QA_EMAIL;
const password = process.env.QA_PASSWORD;
if (!email || !password) {
  console.error("Set QA_EMAIL and QA_PASSWORD (the local principal) first. Nothing was opened.");
  process.exit(2);
}
const only = opt("only", "");
const widthChoice = opt("width", "both");
const limit = Number(opt("limit", "0")) || Infinity;
const outDir = join(process.cwd(), "qa-artifacts", "ui-sweep");
mkdirSync(outDir, { recursive: true });

const SIZES = [
  { name: "desktop", viewport: { width: 1440, height: 900 } },
  { name: "mobile", viewport: { width: 390, height: 844 } },
].filter((s) => widthChoice === "both" || widthChoice === s.name);

async function launch() {
  const wanted = process.env.PW_BROWSER_CHANNEL;
  const tries = [wanted, "chrome", "msedge", undefined].filter((v, i, a) => a.indexOf(v) === i);
  let last;
  for (const channel of tries) {
    try {
      return await chromium.launch(channel ? { channel } : {});
    } catch (e) {
      last = e;
    }
  }
  throw new Error(`No browser could start. Run: npx.cmd playwright install chromium\n${String(last?.message || last).split("\n")[0]}`);
}

// /dashboard is the principal's home: the proxy maps it, so it has no page file of its own.
const pages = ["/dashboard", ...pagesFromApp(join(process.cwd(), "app"))].filter((p) => p.startsWith(only)).slice(0, limit);
console.log(`Base ${base}. ${pages.length} screens x ${SIZES.length} width(s).`);

const browser = await launch();
const loginCtx = await browser.newContext({ viewport: SIZES[0].viewport });
const lp = await loginCtx.newPage();
await lp.goto(`${base}/login`, { waitUntil: "domcontentloaded", timeout: 90000 });
await lp.fill("input[name=email]", email);
await lp.fill("input[name=password]", password);
await lp.click("form button[type=submit]");
try {
  await lp.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 60000 });
} catch {
  console.error("Sign-in did not complete. Check QA_EMAIL and QA_PASSWORD. Nothing else was opened.");
  await browser.close();
  process.exit(3);
}
const state = await loginCtx.storageState();
await loginCtx.close();

const report = [];
let shots = 0;
let n = 0;
for (const size of SIZES) {
  const ctx = await browser.newContext({ viewport: size.viewport, storageState: state });
  await ctx.addInitScript(() => {
    window.__csp = [];
    document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} blocked ${String(e.blockedURI).slice(0, 80)}`));
  });
  const page = await ctx.newPage();
  let consoleErrors = [];
  let badApi = [];
  let pageStatus = null;
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text().replace(/\s+/g, " ").slice(0, 200);
    if (/^Failed to load resource/i.test(t)) return; // the response handler below reports these with the address
    consoleErrors.push(t);
  });
  page.on("pageerror", (e) => consoleErrors.push(`uncaught: ${String(e.message).slice(0, 200)}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.origin !== base) return;
    if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) pageStatus = r.status();
    if (r.status() >= 400 && u.pathname.startsWith("/api/")) badApi.push(`${r.status()} ${r.request().method()} ${u.pathname}`);
    else if (r.status() >= 400 && !r.request().isNavigationRequest() && !/favicon/.test(u.pathname)) badApi.push(`${r.status()} asset ${u.pathname.slice(0, 80)}`);
  });

  for (const path of pages) {
    n += 1;
    consoleErrors = [];
    badApi = [];
    pageStatus = null;
    const t0 = Date.now();
    let text = "";
    let overflowX = null;
    let cspViolations = [];
    let stuckLoading = false;
    let finalPath = path;
    let navError = null;
    try {
      await page.goto(`${base}${path}`, { waitUntil: "domcontentloaded", timeout: 90000 });
      await page.waitForLoadState("networkidle", { timeout: 8000 }).catch(() => {});
      await page.waitForTimeout(600);
      finalPath = new URL(page.url()).pathname;
      const snap = await page.evaluate(() => {
        const de = document.documentElement;
        const client = de.clientWidth;
        const scroll = de.scrollWidth;
        const culprits = [];
        if (scroll > client + 1) {
          for (const el of document.body.querySelectorAll("*")) {
            const r = el.getBoundingClientRect();
            if (r.width > 0 && r.height > 0 && r.right > client + 1) culprits.push({ right: Math.round(r.right), d: `${el.tagName.toLowerCase()}${el.className && typeof el.className === "string" ? "." + el.className.split(/\s+/)[0].slice(0, 30) : ""}` });
          }
          culprits.sort((a, b) => b.right - a.right);
        }
        return { text: (document.body.innerText || "").slice(0, 30000), client, scroll, culprits: culprits.slice(0, 3).map((c) => `${c.d} to ${c.right}px`), csp: window.__csp || [] };
      });
      text = snap.text;
      cspViolations = [...new Set(snap.csp)].slice(0, 3);
      if (snap.scroll > snap.client + 1) overflowX = { scroll: snap.scroll, client: snap.client, culprits: snap.culprits };
      stuckLoading = text.split("\n").some((l) => /^\s*Loading[\w\s.…]*$/i.test(l));
    } catch (e) {
      navError = String(e.message || e).split("\n")[0].slice(0, 160);
    }
    const findings = navError
      ? [`did not load: ${navError}`]
      : findingsFor({ text, overflowX, status: pageStatus, finalPath, wantedPath: path, consoleErrors: [...new Set(consoleErrors)].slice(0, 4), cspViolations, badApi: [...new Set(badApi)].slice(0, 6), stuckLoading });
    const row = { path, width: size.name, finalPath, status: pageStatus, ms: Date.now() - t0, findings };
    if (findings.length && shots < 80) {
      shots += 1;
      const file = `${size.name}-${path.replace(/[^a-z0-9]+/gi, "_")}.png`;
      await page.screenshot({ path: join(outDir, file), fullPage: false }).catch(() => {});
      row.screenshot = file;
    }
    report.push(row);
    console.log(`[${n}/${pages.length * SIZES.length}] ${size.name.padEnd(7)} ${path}  ${findings.length ? `! ${findings.length}` : "ok"}`);
  }
  await ctx.close();
}
await browser.close();

writeFileSync(join(outDir, "report.json"), JSON.stringify(report, null, 1));
const bad = report.filter((r) => r.findings.length);
const lines = [`ui-sweep: ${report.length} page loads, ${bad.length} with findings, ${report.length - bad.length} clean.`];
for (const r of bad) lines.push(`${r.width} ${r.path}${r.finalPath !== r.path ? ` -> ${r.finalPath}` : ""}\n   - ${r.findings.slice(0, 4).join("\n   - ")}`);
writeFileSync(join(outDir, "summary.txt"), lines.join("\n"));
console.log("\n" + lines.join("\n"));
console.log(`\nFull report: ${join(outDir, "report.json")}`);
