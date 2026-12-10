import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { quote, extensionPaise, clampStudents, formatPaise, toPaise } from "@/lib/pricing/engine";
import { BASE_MONTHLY_RUPEES, EXTENSIONS, bandFor } from "@/lib/pricing/config";
import { isPluginKey } from "@/lib/plugins/keys";
import { QUESTIONS } from "@/lib/readiness/questions";
import { score, whatsappMessage } from "@/lib/readiness/scoring";
import { CATEGORIES, COMPANY, INTEGRATIONS, MODULES, RESOURCES, SOLUTIONS, WEBSITES, STATUS_LABEL } from "@/lib/marketing/catalog";

describe("pricing engine", () => {
  it("500 students, no extensions: 1499 + 5000 = 6499, GST 1169.82", () => {
    const q = quote({ students: 500, extensions: [] });
    expect(q.subtotalPaise).toBe(649900);
    expect(q.gstPaise).toBe(116982);
    expect(q.totalPaise).toBe(766882);
  });
  const ext = (k: string) => EXTENSIONS.find((e) => e.key === k)!;
  it("rate card: fee recovery is Rs4/student with a Rs999 minimum", () => {
    expect(extensionPaise(ext("fee_recovery"), 100)).toBe(99900); // 400 -> minimum
    expect(extensionPaise(ext("fee_recovery"), 250)).toBe(100000); // 1000 > min
    expect(extensionPaise(ext("fee_recovery"), 2000)).toBe(800000);
  });
  it("rate card: parent AI is Rs3/student with a Rs999 minimum", () => {
    expect(extensionPaise(ext("parent_ai"), 200)).toBe(99900);
    expect(extensionPaise(ext("parent_ai"), 1000)).toBe(300000);
  });
  it("rate card: size bands (<=500, 501-1500, >1500) for Pulse and CRM Pro", () => {
    const at = (k: string, n: number) => extensionPaise(ext(k), n) / 100;
    expect([at("principal_pulse", 500), at("principal_pulse", 501), at("principal_pulse", 1500), at("principal_pulse", 1501)]).toEqual([1499, 2499, 2499, 3999]);
    expect([at("admission_crm", 500), at("admission_crm", 501), at("admission_crm", 1500), at("admission_crm", 1501)]).toEqual([999, 1499, 1499, 2499]);
    expect(bandFor(1500)).toBe("mid");
  });
  it("WhatsApp hub has no monthly fee, and the DPDP vault is no longer a paid toggle", () => {
    expect(extensionPaise(ext("whatsapp_hub"), 5000)).toBe(0);
    expect(EXTENSIONS.map((e) => e.key)).not.toContain("dpdp_vault");
    const base = quote({ students: 500, extensions: [] }).totalPaise;
    expect(quote({ students: 500, extensions: ["whatsapp_hub"] }).totalPaise).toBe(base);
    expect(quote({ students: 500, extensions: ["dpdp_vault"] }).totalPaise).toBe(base);
  });
  it("every extension key is a real plugin key", () => { for (const e of EXTENSIONS) expect(isPluginKey(e.key)).toBe(true); });
  it("adds extensions and ignores unknown or duplicate keys", () => {
    const a = quote({ students: 100, extensions: ["admission_crm"] });
    const b = quote({ students: 100, extensions: ["admission_crm", "admission_crm", "free_everything"] });
    expect(b.totalPaise).toBe(a.totalPaise);
    expect(a.subtotalPaise).toBe(toPaise(BASE_MONTHLY_RUPEES) + 100 * 1000 + 99900);
  });
  it("clamps hostile inputs", () => {
    expect(clampStudents(-5)).toBe(50);
    expect(clampStudents(1e9)).toBe(10000);
    expect(clampStudents(NaN)).toBe(500);
    expect(quote({ students: 100, extensions: [], creditMonths: 99 }).creditMonths).toBe(6);
  });
  it("uses Indian digit grouping", () => { expect(formatPaise(14990000)).toBe("₹1,49,900"); });
});

describe("readiness scoring", () => {
  const all = (a: "yes" | "partial" | "no") => Object.fromEntries(QUESTIONS.map((q) => [q.id, a]));
  it("all yes = 100 on_track, all no = 0 start_now", () => {
    expect(score(all("yes"))).toMatchObject({ score: 100, level: "on_track", complete: true });
    expect(score(all("no"))).toMatchObject({ score: 0, level: "start_now" });
  });
  it("unanswered counts as no, and tampered values are ignored", () => {
    expect(score({}).score).toBe(0);
    expect(score({ notice: "yes", photo_consent: "hack" as never }).answered).toBe(1);
  });
  it("ranks higher-weight gaps first and the WhatsApp text has no PII beyond the optional school name", () => {
    const r = score({ ...all("yes"), cbse_fresh: "no", notice: "no" });
    expect(r.gaps[0]?.question.id).toBe("notice");
    const m = whatsappMessage(r, "en");
    expect(m).toContain("Score:");
    expect(whatsappMessage(r, "hi", "X".repeat(200)).length).toBeLessThan(500);
  });
  it("every question is bilingual", () => {
    for (const q of QUESTIONS) for (const f of [q.q, q.short, q.fix]) { expect(f.en.length).toBeGreaterThan(3); expect(f.hi.length).toBeGreaterThan(3); }
  });
});

describe("marketing guards", () => {
  const walk = (d: string): string[] => readdirSync(d).flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = [...walk("app/(marketing)"), ...walk("components/marketing")].filter((f) => f.endsWith(".tsx"));
  it("no inline style attributes and no three.js", () => {
    for (const f of files) { const s = readFileSync(f, "utf8"); expect(s, f).not.toMatch(/\sstyle=\{?["{]/); expect(s, f).not.toMatch(/three|@react-three/i); }
    const pkg = JSON.parse(readFileSync("package.json", "utf8"));
    expect(Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).some((d) => /three/i.test(d))).toBe(false);
  });
  it("/colleges is noindex and absent from sitemap and homepage", () => {
    expect(readFileSync("app/(marketing)/colleges/page.tsx", "utf8")).toMatch(/index:\s*false/);
    expect(readFileSync("app/sitemap.ts", "utf8")).not.toMatch(/colleges/);
    expect(readFileSync("app/(marketing)/page.tsx", "utf8")).not.toMatch(/colleges/);
  });
  it("marketing pages use lucide icons, not bare Unicode glyphs", () => {
    for (const f of files) expect(readFileSync(f, "utf8"), f).not.toMatch(/[✓✔▲●→]/);
  });
  it("only the known interactive islands are client components", () => {
    const clients = files.filter((f) => /^\s*["']use client["']/m.test(readFileSync(f, "utf8"))).map((f) => f.split(/[\\/]/).pop());
    expect(clients.sort()).toEqual(["InlineDemoForm.tsx", "InteractiveThemeStage.tsx", "MarketingMegaNav.tsx", "MobileNav.tsx", "OfferPopup.tsx", "ProductTourClient.tsx", "ReadinessChecker.tsx", "Reveal.tsx", "ScrollProgressBar.tsx"]);
  });
});

describe("marketing catalog", () => {
  const status = (slug: string) => MODULES.find((m) => m.slug === slug)?.status;
  it("has the agreed shape and statuses", () => {
    expect(MODULES).toHaveLength(30); expect(SOLUTIONS).toHaveLength(7); expect(INTEGRATIONS).toHaveLength(7);
    expect([WEBSITES.length, RESOURCES.length, COMPANY.length]).toEqual([4, 8, 6]);
    expect(status("admission-management")).toBe("available"); expect(status("accounting")).toBe("addon"); expect(status("school-magazine-studio")).toBe("addon");
    expect(status("student-management")).toBe("available"); expect(status("multi-campus")).toBe("planned");
  });
  it("every module has a valid category, status, related slugs and non-empty content", () => {
    const slugs = new Set(MODULES.map((m) => m.slug));
    expect(slugs.size).toBe(MODULES.length);
    for (const m of MODULES) {
      expect(CATEGORIES.some((c) => c.id === m.category), m.slug).toBe(true);
      expect(Object.keys(STATUS_LABEL)).toContain(m.status);
      for (const r of m.related) expect(slugs.has(r) || INTEGRATIONS.some((i) => i.slug === r), `${m.slug} -> ${r}`).toBe(true);
      expect(m.caps.length, m.slug).toBeGreaterThanOrEqual(4); expect(m.workflow.length, m.slug).toBeGreaterThanOrEqual(4); expect(m.problem.length).toBeGreaterThan(30);
    }
    for (const s of SOLUTIONS) for (const x of s.modules) expect(slugs.has(x), `${s.slug} -> ${x}`).toBe(true);
  });
});
