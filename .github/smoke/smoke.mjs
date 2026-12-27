// CI smoke + visual audit: visits every public page on desktop and phone, records status, console/page errors,
// failed requests, horizontal overflow (layout spilling off-screen), broken images and broken internal links,
// and saves screenshots. Output: smoke-out/report.json + smoke-out/shots/*.jpg
import { chromium } from "playwright";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";

const BASE = process.env.SMOKE_BASE ?? "http://localhost:3000";
const out = "smoke-out";
mkdirSync(`${out}/shots`, { recursive: true });

console.log("fetching sitemap");
const sm = await (await fetch(`${BASE}/sitemap.xml`, { signal: AbortSignal.timeout(30000) })).text();
console.log("sitemap bytes", sm.length);
const fromSitemap = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
const extra = ["/login", "/signup", "/forgot-password", "/reset-password", "/demo", "/faq", "/onboarding", "/dashboard", "/hq", "/portal/principal", "/this-page-does-not-exist",
  // phone dock fixtures (served only when the server has DQ_UI_FIXTURES=1); "-more" opens the More sheet before the screenshot
  "/dev/dock/principal", "/dev/dock/principal-more", "/dev/dock/parent-more", "/dev/dock/console", "/dev/dock/console-more"];
const paths = [...new Set([...fromSitemap, ...extra])];

const browser = await chromium.launch({ channel: "chrome", args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE localhost"] }); // nothing but this machine resolves, for pages and the browser itself
const views = { desktop: { width: 1366, height: 900 }, mobile: { width: 390, height: 844, isMobile: true, hasTouch: true } };
const report = [];
const internal = new Set();
const blocked = new Set(); // hosts the pages asked for that are not this server: refused, never fetched
const isolate = (ctx) => ctx.route("**/*", (route) => {
  const u = new URL(route.request().url());
  if (u.origin === new URL(BASE).origin || u.protocol === "data:" || u.protocol === "blob:") return route.continue();
  blocked.add(u.host);
  return route.abort();
});
async function visit(ctx, vname, p) {
    const page = await ctx.newPage();
    const errors = [], failed = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text().slice(0, 300)); });
    page.on("pageerror", (e) => errors.push(`pageerror: ${String(e.message).slice(0, 300)}`));
    page.on("response", (r) => { if (r.status() >= 400 && r.url().startsWith(BASE) && !r.url().includes("/_next/webpack-hmr")) failed.push(`${r.status()} ${r.url().replace(BASE, "")}`); });
    let status = 0, finalUrl = "";
    try {
      const res = await page.goto(BASE + p, { waitUntil: "load", timeout: 25000 });
      status = res?.status() ?? 0; finalUrl = page.url().replace(BASE, "");
      await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {});
      // scroll through the page so scroll-triggered sections reveal before the full-page screenshot
      await page.evaluate(async () => { for (let y = 0; y < document.body.scrollHeight; y += 600) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 60)); } window.scrollTo(0, 0); });
      await page.waitForTimeout(500);
      if (p.endsWith("-more")) { await page.click('button[aria-controls="drona-dock-sheet"]', { timeout: 3000 }).catch(() => {}); await page.waitForTimeout(400); }
      const info = await page.evaluate(() => {
        // on a phone the browser zooms out to fit a page that is too wide, so innerWidth grows with the page: measure against the screen
        const sw = document.documentElement.scrollWidth, iw = Math.min(window.innerWidth, screen.width);
        const wide = [...document.querySelectorAll("body *")].filter((el) => { const r = el.getBoundingClientRect(); return r.right > iw + 2 && r.width > 0 && getComputedStyle(el).position !== "fixed"; }).slice(0, 5).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ").slice(0, 3).join(".")} right=${Math.round(el.getBoundingClientRect().right)}`);
        const imgs = [...document.images].filter((i) => i.complete && i.naturalWidth === 0).map((i) => i.currentSrc || i.src).slice(0, 5);
        const links = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href")).filter((h) => h && h.startsWith("/") && !h.startsWith("//"));
        const emptyLinks = [...document.querySelectorAll("a")].filter((a) => !a.getAttribute("href") || a.getAttribute("href") === "#").length;
        return { overflow: sw > iw + 2 ? sw - iw : 0, wide, imgs, links, emptyLinks, title: document.title, h1: document.querySelector("h1")?.textContent?.trim().slice(0, 120) ?? null };
      });
      info.links.forEach((l) => internal.add(l.split("#")[0]));
      const shot = `${vname}${p === "/" ? "_home" : p.replace(/\//g, "_")}.jpg`;
      await page.screenshot({ path: `${out}/shots/${shot}`, fullPage: true, type: "jpeg", quality: 55 });
      report.push({ view: vname, path: p, status, finalUrl, ...info, links: undefined, linkCount: info.links.length, errors, failed, shot });
    } catch (e) {
      report.push({ view: vname, path: p, status, error: String(e).slice(0, 300), errors, failed });
    }
    await page.close();
    appendFileSync(`${out}/pages.jsonl`, JSON.stringify(report[report.length - 1]) + "\n");
    console.log(`[${vname}] ${p} ${status}`);
}
for (const [vname, vp] of Object.entries(views)) {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, isMobile: !!vp.isMobile, hasTouch: !!vp.hasTouch, reducedMotion: "reduce" });
  await isolate(ctx);
  const queue = [...paths];
  await Promise.all(Array.from({ length: 4 }, async () => { for (let p = queue.shift(); p; p = queue.shift()) await visit(ctx, vname, p); }));
  await ctx.close();
}
const linkStatus = {};
for (const l of [...internal].sort()) {
  try { const r = await fetch(BASE + l, { redirect: "manual" }); linkStatus[l] = r.status; } catch { linkStatus[l] = 0; }
}
await browser.close();
const brokenLinks = Object.entries(linkStatus).filter(([, s]) => s >= 400 || s === 0);
writeFileSync(`${out}/report.json`, JSON.stringify({ base: BASE, pages: report, brokenLinks, linkCount: Object.keys(linkStatus).length }, null, 1));
const bad = report.filter((r) => r.error || r.status >= 500 || r.errors?.length || r.overflow || r.imgs?.length);
console.log(`pages=${report.length} internalLinks=${Object.keys(linkStatus).length} brokenLinks=${brokenLinks.length} pagesWithIssues=${bad.length}`);
const errCount = new Map();
for (const r of report) for (const e of r.errors ?? []) errCount.set(e, (errCount.get(e) ?? 0) + 1);
console.log(`external hosts refused: ${[...blocked].sort().join(", ") || "none"}`);
console.log("--- console errors (count, message) ---");
for (const [e, n] of [...errCount].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${n}x ${e}`);
const failed = new Map();
for (const r of report) for (const f of r.failed ?? []) failed.set(f, (failed.get(f) ?? 0) + 1);
console.log("--- failed requests ---");
for (const [f, n] of [...failed].sort((a, b) => b[1] - a[1]).slice(0, 25)) console.log(`${n}x ${f}`);
console.log("--- layout overflow (phone) ---");
for (const r of report.filter((x) => x.overflow)) console.log(`[${r.view}] ${r.path} +${r.overflow}px ${(r.wide ?? []).join(" | ")}`);
console.log("--- pages ---");
for (const b of bad) console.log(`- [${b.view}] ${b.path} status=${b.status} overflow=${b.overflow ?? "-"} errors=${b.errors?.length ?? 0} imgs=${b.imgs?.length ?? 0} ${b.error ?? ""}`);
for (const [l, s] of brokenLinks) console.log(`  broken link ${s} ${l}`);
