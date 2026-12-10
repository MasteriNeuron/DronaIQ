import type { LoadedSite } from "@/lib/site/load";
import { contentFromBlocks, toValues } from "@/lib/site/preschool/content";
import { PreschoolPage } from "./PreschoolPage";

/** A pre-school's home page: the school's own site content in its chosen pre-school design. */
export function PreschoolSite({ site }: { site: LoadedSite }) {
  if (!site.preschool) return null;
  const { ctx, env } = site;
  const content = contentFromBlocks({
    tenantId: ctx.tenant.id, name: ctx.tenant.name, city: ctx.tenant.city, lang: env.lang,
    blocks: site.blocks, header: site.header, footer: site.footer, whatsapp: env.whatsappNumber,
    media: env.media.filter((m) => m.kind === "image").map((m) => ({ key: m.storageKey, alt: m.altText, caption: m.caption ?? "" })),
  });
  return <PreschoolPage design={site.preschool.design} values={toValues(content)} enquirySlug={env.canEnquire ? ctx.tenant.slug : null} demo={env.demo === true} />;
}
