import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ICONS } from "@/components/marketing/icons";
import { COMPANY, PHILOSOPHY, RESOURCES, WEBSITES } from "@/lib/marketing/catalog";
import { POLICIES, legalHref } from "@/lib/legal/policies";
import { SUB_PROCESSORS } from "@/lib/legal/company";
import { INDEXABLE_PATHS } from "@/lib/seo/registry";

const ROOT = process.cwd();

describe("company, resource and legal pages", () => {
  it("every icon a page names exists (an unknown key would silently fall back)", () => {
    const keys: string[] = [];
    for (const p of [...COMPANY, ...RESOURCES, ...PHILOSOPHY, ...WEBSITES]) {
      keys.push(p.icon, ...(p.highlights?.items.map((i) => i.icon) ?? []), ...(p.flow?.steps.map((i) => i.icon) ?? []), ...p.sections.flatMap((s) => (s.icon ? [s.icon] : [])));
    }
    for (const p of POLICIES) keys.push(p.icon, ...p.glance.map((g) => g.icon));
    for (const k of keys) expect(ICONS[k], k).toBeDefined();
  });

  it("every company page has real substance: highlights or several sections, and an honest CTA", () => {
    for (const p of COMPANY) {
      expect(p.highlights?.items.length ?? 0, p.slug).toBeGreaterThanOrEqual(4);
      expect(p.sections.length, p.slug).toBeGreaterThanOrEqual(1);
      expect(p.cta.href).toMatch(/^\//);
    }
  });

  it("the six policies exist as pages, are indexable, and are linked from the footer", () => {
    const footer = readFileSync(join(ROOT, "components/marketing/MarketingChrome.tsx"), "utf8");
    expect(footer).toContain("POLICIES.map((p) => <li key={p.slug}><Link href={legalHref(p.slug)}");
    for (const p of POLICIES) {
      expect(existsSync(join(ROOT, "app/(marketing)", legalHref(p.slug).slice(1), "page.tsx")), p.slug).toBe(true);
      expect(INDEXABLE_PATHS).toContain(legalHref(p.slug));
      expect(p.sections.at(-1)!.id, p.slug).toBe("contact");
    }
    expect(INDEXABLE_PATHS).toContain("/support");
  });

  it("the privacy policy names every service provider, says where data is stored, and covers children and AI", () => {
    const privacy = JSON.stringify(POLICIES.find((p) => p.slug === "privacy-policy"));
    for (const s of SUB_PROCESSORS) expect(privacy).toContain(s.name);
    // providers are described by role; the public policies never advertise the infrastructure vendors
    expect(privacy).not.toMatch(/Supabase|MilesWeb|DeepSeek|Telegram|AWS|ap-south/i);
    expect(privacy).toMatch(/Mumbai/);
    for (const id of ["children", "ai", "rights", "storage"]) expect(privacy).toContain(`"id":"${id}"`);
  });
});
