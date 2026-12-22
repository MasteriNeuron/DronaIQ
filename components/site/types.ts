import type { Lang } from "@/lib/site/blocks";
import type { DisclosureRecord } from "@/lib/site/repository";
import type { MediaRecord } from "@/lib/gallery/guard";

export interface BlockEnv {
  tenantId: string;
  /** Sent with forms posted from the platform host (/s/<slug>), where the host alone does not name the school. */
  tenantSlug?: string;
  /** The school's own logo (brand_config.logo, migration 058), or none: the header then shows the initial. */
  logoUrl?: string | null;
  tenantName: string;
  lang: Lang;
  /** Raw query params, used for server-side tab/filter state (zero client JS). */
  query: Record<string, string | undefined>;
  basePath: string;
  canEnquire: boolean;
  disclosures: DisclosureRecord[];
  media: MediaRecord[];
  navPages: { slug: string; title: string }[];
  whatsappNumber?: string;
  enquiryStatus?: string;
  /** "" on a school's own host; "/s/<slug>" for a school, or "/demo" for the sandbox, served from the platform host. */
  sitePrefix?: string;
  demo?: boolean;
  /** The hero arrangement the chosen layout is drawn for; it wins over the block's stored variant. */
  layoutHero?: "split" | "full-bleed" | "stat-card";
  /** How this layout arranges school photos in the hero. */
  layoutPhoto?: "wash" | "curve" | "cover" | "split";
  /** A hero design from lib/site/heroes/catalog.ts; when set it replaces the layout's own hero. */
  heroDesign?: string;
  /** Nav bar, button and section designs the school picked (lib/site/sections/catalog.ts). */
  sections?: import("@/lib/site/sections/catalog").SiteSections;
  /** The header block, for sections that show its phone or admissions line. */
  headerContent?: import("@/lib/site/blocks").BlockContent<"header">;
}

/** Site-internal href ("/#x", "/mandatory-public-disclosure") → correct for the current mount point. External and hash-only hrefs pass through. */
export const siteHref = (env: BlockEnv, href: string) => {
  const pre = env.sitePrefix ?? "";
  if (!pre || !href.startsWith("/") || href.startsWith("//")) return href;
  return href === "/" ? pre : href.startsWith("/#") ? `${pre}${href.slice(1)}` : `${pre}${href}`;
};

export const qs = (env: BlockEnv, patch: Record<string, string | undefined>) => {
  const p = new URLSearchParams();
  const merged = { ...env.query, ...patch };
  for (const [k, v] of Object.entries(merged)) if (v) p.set(k, v);
  const s = p.toString();
  return `${env.basePath}${s ? `?${s}` : ""}`;
};

/** The school's own sign-in page. Always on the platform host, where the portal's session cookie lives. */
export function schoolLoginHref(env: Pick<BlockEnv, "tenantSlug">, siteUrl: string): string {
  return env.tenantSlug ? `${siteUrl}/s/${env.tenantSlug}/login` : `${siteUrl}/login`;
}
