import { schoolLoginHref } from "@/components/site/types";
import { SITE_URL } from "@/lib/marketing/site";
import type { LoadedSite } from "@/lib/site/load";
import { jsonLdString } from "@/lib/seo/site";
import { ALL_PALETTE_SEEDS, buildPalette } from "@/lib/site/design";
import { contentFromBlocks, toValues } from "@/lib/site/preschool/content";
import { nearestSitePalette, preschoolChromeCss } from "@/lib/site/preschool/chrome";
import { AiraMount } from "@/components/aira/AiraMount";
import { PreschoolChrome } from "./PreschoolChrome";
import { PreschoolPage } from "./PreschoolPage";

/**
 * A pre-school's home page: the school's own site content in its chosen pre-school design, with what a school site has
 * around it: contact buttons, the phone action bar, Aira (separately billed service; playful look and colours matched to the
 * design until the school sets its own) and the search-engine data (JSON-LD).
 */
export function PreschoolSite({ site }: { site: LoadedSite }) {
  if (!site.preschool) return null;
  const { ctx, env } = site;
  const design = site.preschool.design;
  const content = contentFromBlocks({
    tenantId: ctx.tenant.id, name: ctx.tenant.name, city: ctx.tenant.city, lang: env.lang,
    blocks: site.blocks, header: site.header, footer: site.footer, whatsapp: env.whatsappNumber,
    media: env.media.filter((m) => m.kind === "image").map((m) => ({ key: m.storageKey, alt: m.altText, caption: m.caption ?? "" })),
  });
  const header = site.header?.content as { phone?: string; whatsappNumber?: string } | undefined;
  const contact = { phone: header?.phone ?? content.contact.phone, whatsappNumber: header?.whatsappNumber ?? env.whatsappNumber, schoolName: ctx.tenant.name };
  const aira = ctx.isActive("aira_assistant")
    ? <AiraMount tenantId={ctx.tenant.id} tenantSlug={ctx.tenant.slug} schoolName={ctx.tenant.name} defaultStyle="playful"
        sitePaletteId={nearestSitePalette(design.id, ALL_PALETTE_SEEDS.map(buildPalette))} />
    : null;
  return (
    <PreschoolChrome design={design} contact={contact} lang={env.lang === "hi" ? "hi" : "en"} aira={aira} loginHref={schoolLoginHref(env, SITE_URL)}>
      <PreschoolPage design={design} values={toValues(content)} enquirySlug={env.canEnquire ? ctx.tenant.slug : null} demo={env.demo === true} extraCss={preschoolChromeCss(design.id)} />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(site.jsonLd) }} />
    </PreschoolChrome>
  );
}
