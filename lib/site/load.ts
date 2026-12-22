import { publicMediaUrl } from "@/lib/site/mediaUrl";
import { SECTION_KEYS, resolveSections } from "@/lib/site/sections/catalog";
import { allowedLooks, hasPremiumLooks } from "./premium";
import "server-only";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import type { BlockEnv } from "@/components/site/types";
import { selectRenderableBlocks, type RenderableBlock } from "./blocks";
import { parseLang, requireSiteContext, resolveTheme, siteMount, type SiteContext } from "./context";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { isEntitlementActive } from "@/lib/tenant/resolver";
import { cachedSiteRepository, type SiteRepository, type PageRecord } from "./repository";
import { memo } from "./memo";
import { buildJsonLd, canonicalOrigin, pagePath } from "@/lib/seo/site";
import { resolveDesign, type Design } from "./design";
import { readyHero } from "./heroes/catalog";
import { parseHx } from "./heroes/studio";
import { allowedPreschoolDesign, type PreschoolDesign } from "./preschool/catalog";

export type SearchParams = Record<string, string | string[] | undefined>;

export interface LoadedSite {
  ctx: SiteContext;
  theme: string;
  /** Layout and palette (lib/site/design.ts). Sandbox schools may preview any of them with ?layout=&palette=. */
  design: Design;
  env: BlockEnv;
  header: RenderableBlock | undefined;
  footer: RenderableBlock | undefined;
  blocks: RenderableBlock[];
  page: PageRecord | null;
  origin: string;
  jsonLd: unknown[];
  previewEnabled: boolean;
  /** Set for a pre-school (brand_config.schoolKind "preschool"): its home page uses one of the 79 pre-school designs. */
  preschool: { design: PreschoolDesign } | null;
}

const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export const DEMO_TENANT_SLUG = "demo-cbse";
export interface Mount { prefix: string; demo: boolean }
const OWN_HOST: Mount = { prefix: "", demo: false };

export async function loadSite(
  tenantSlug: string,
  pageSlug: string | "disclosure",
  sp: SearchParams,
  repo: SiteRepository = cachedSiteRepository,
): Promise<LoadedSite> {
  const prefix = await siteMount(tenantSlug);
  return assembleSite(await requireSiteContext(tenantSlug), pageSlug, sp, repo, prefix ? { prefix, demo: false } : OWN_HOST);
}

/**
 * The public sandbox on the platform host (/demo). The tenant is fixed to demo-cbse by slug, never by Host or URL,
 * and only a tenant flagged brand_config.demo may be served this way.
 */
export async function loadDemoSite(
  pageSlug: string | "disclosure",
  sp: SearchParams,
  repo: SiteRepository = cachedSiteRepository,
): Promise<LoadedSite> {
  const tenant = await memo(`tenant:${DEMO_TENANT_SLUG}`, () => supabaseTenantStore.findTenantBySlug(DEMO_TENANT_SLUG));
  if (!tenant || tenant.status === "suspended" || (tenant.brandConfig as { demo?: boolean }).demo !== true) notFound();
  const rows = await memo(`entitlements:${tenant.id}`, () => supabaseTenantStore.listEntitlements(tenant.id));
  const entitlements = Object.fromEntries(rows.map((e) => [e.pluginKey, e]));
  const now = new Date();
  const ctx: SiteContext = { tenant, themeId: tenant.themeId, entitlements, isActive: (k) => isEntitlementActive(entitlements[k], now) };
  return assembleSite(ctx, pageSlug, sp, repo, { prefix: "/demo", demo: true });
}

async function assembleSite(ctx: SiteContext, pageSlug: string | "disclosure", sp: SearchParams, repo: SiteRepository, mount: Mount): Promise<LoadedSite> {
  const tenantId = ctx.tenant.id;
  const lang = parseLang(sp.lang);
  const theme = resolveTheme(ctx, sp.theme);
  const canPreview = (ctx.tenant.brandConfig as { allowThemePreview?: boolean }).allowThemePreview === true;
  // Premium looks need a premium plan; the sandbox shows them all so visitors can try every one.
  const premium = canPreview || hasPremiumLooks(ctx.tenant.plan, ctx.tenant.status);
  const brandDesign = allowedLooks((ctx.tenant.brandConfig as { design?: { layout?: string; palette?: string; hero?: string; preschool?: string } & Record<string, unknown> }).design, premium);
  const isPreschool = (ctx.tenant.brandConfig as { schoolKind?: string }).schoolKind === "preschool";
  const design = resolveDesign(canPreview && first(sp.layout) ? { layout: first(sp.layout), palette: first(sp.palette) } : brandDesign, theme);
  // The hero design is the school's own choice; sandbox schools may preview any built design with ?hero=.
  const heroPick = canPreview && first(sp.hero) ? first(sp.hero) : brandDesign?.hero;
  const heroDesign = readyHero(heroPick)?.id ?? parseHx(heroPick)?.id;
  // Nav bar, buttons and the numbers / why-choose-us / facilities sections: the school's choice, previewable on sandbox schools.
  const sections = resolveSections(brandDesign, canPreview ? Object.fromEntries(SECTION_KEYS.map((k) => [k, first(sp[k])])) : {});

  const isDisclosure = pageSlug === "disclosure";
  if (isDisclosure && !ctx.isActive("cbse_disclosure")) notFound();

  const [globalRows, pages, pageData] = await Promise.all([
    repo.getGlobalBlocks(tenantId),
    repo.listPublishedPages(tenantId),
    isDisclosure ? Promise.resolve(null) : repo.getPublishedPage(tenantId, pageSlug),
  ]);
  if (!isDisclosure && !pageData) notFound();

  const globals = selectRenderableBlocks(globalRows, ctx.isActive);
  const blocks = pageData ? selectRenderableBlocks(pageData.blocks, ctx.isActive) : [];
  const needsMedia = blocks.some((b) => b.type === "gallery") || (isPreschool && pageSlug === "");
  const [disclosures, media] = await Promise.all([
    isDisclosure || blocks.some((b) => b.type === "cbse_disclosure") ? repo.getPublicDisclosures(tenantId) : Promise.resolve([]),
    needsMedia ? repo.getPublicMedia(tenantId) : Promise.resolve([]),
  ]);

  const brand = ctx.tenant.brandConfig as { contact?: { whatsapp?: string } };
  const query: Record<string, string | undefined> = {};
  for (const k of ["lang", "stage", "category", "class", "album", "theme", "layout", "palette", "hero", "design", ...SECTION_KEYS]) query[k] = first(sp[k]);
  const origin = canonicalOrigin(ctx.tenant, process.env.PLATFORM_ROOT_DOMAIN ?? "dronaiq.in");
  const innerPath = isDisclosure ? "/mandatory-public-disclosure" : pagePath(pageSlug);
  const path = mount.prefix ? (innerPath === "/" ? mount.prefix : `${mount.prefix}${innerPath}`) : innerPath;
  const title = isDisclosure ? "Mandatory Public Disclosure" : pageData!.page.title;

  return {
    ctx, theme, design, page: pageData?.page ?? null, origin,
    header: globals.find((b) => b.type === "header"),
    footer: globals.find((b) => b.type === "footer"),
    blocks,
    previewEnabled: (ctx.tenant.brandConfig as { allowThemePreview?: boolean }).allowThemePreview === true,
    preschool: isPreschool && pageSlug === "" ? { design: allowedPreschoolDesign(canPreview && first(sp.design) ? first(sp.design) : brandDesign?.preschool, premium) } : null,
    env: {
      tenantId, tenantSlug: ctx.tenant.slug, tenantName: ctx.tenant.name, lang, query, basePath: path,
      logoUrl: typeof (ctx.tenant.brandConfig as { logo?: unknown }).logo === "string" ? publicMediaUrl(tenantId, (ctx.tenant.brandConfig as { logo: string }).logo) : null,
      canEnquire: !mount.demo && ctx.isActive("admission_crm"), sitePrefix: mount.prefix, demo: mount.demo, disclosures, media,
      navPages: pages.filter((p) => p.showInNav).map((p) => ({ slug: p.slug, title: p.title })),
      whatsappNumber: brand.contact?.whatsapp, enquiryStatus: first(sp.enquiry), layoutHero: design.layout.hero, layoutPhoto: design.layout.photo, heroDesign, sections,
      headerContent: globals.find((b) => b.type === "header")?.content as LoadedSite["env"]["headerContent"],
    },
    jsonLd: buildJsonLd(ctx.tenant, origin, [{ name: ctx.tenant.name, path: "/" }, ...(innerPath === "/" ? [] : [{ name: title, path: innerPath }])]),
  };
}

export function metadataFor(site: LoadedSite, path: string, title: string, description?: string): Metadata {
  const t = site.page?.seo.title ?? `${title} | ${site.ctx.tenant.name}`;
  const d = site.page?.seo.description ?? description ?? `${site.ctx.tenant.name}, ${site.ctx.tenant.city ?? "India"}`;
  const url = site.origin + path;
  return {
    title: t, description: d, alternates: { canonical: url },
    openGraph: { title: t, description: d, url, siteName: site.ctx.tenant.name, type: "website", locale: site.env.lang === "hi" ? "hi_IN" : "en_IN" },
    robots: { index: true, follow: true },
  };
}
