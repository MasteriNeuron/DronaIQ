import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/marketing/site";
import { COMPANY, INTEGRATIONS, MODULES, PHILOSOPHY, RESOURCES, SOLUTIONS, WEBSITES } from "@/lib/marketing/catalog";

// Platform host only (tenant hosts are rewritten to their own sitemap). The isolated college page is deliberately omitted.
export default function sitemap(): MetadataRoute.Sitemap {
  const paths = [
    "", "/pricing", "/dpdp-readiness-check", "/platform", "/integrations",
    ...MODULES.map((m) => `/platform/${m.slug}`), ...SOLUTIONS.map((s) => `/solutions/${s.slug}`), ...INTEGRATIONS.map((i) => `/integrations/${i.slug}`),
    ...WEBSITES.map((w) => `/websites/${w.slug}`), ...RESOURCES.map((r) => `/resources/${r.slug}`), ...COMPANY.map((c) => `/company/${c.slug}`), ...PHILOSOPHY.map((c) => `/philosophy/${c.slug}`),
  ];
  return paths.map((p) => ({ url: `${SITE_URL}${p}`, changeFrequency: "monthly", priority: p === "" ? 1 : 0.8 }));
}
