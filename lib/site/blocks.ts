import { z } from "zod";
import type { PluginKey } from "@/lib/plugins/keys";

export type Lang = "en" | "hi";
export const L = z.union([z.string().max(4000), z.object({ en: z.string().max(4000), hi: z.string().max(4000).optional() })]);
/** A short bilingual text: plain English (as saved before) or { en, hi }, each at most n characters. */
const Ls = (n: number) => z.union([z.string().max(n), z.object({ en: z.string().max(n), hi: z.string().max(n).optional() })]);
export type LocalizedText = z.infer<typeof L>;

/** Resolves a localized field, falling back to English. */
export function tr(v: LocalizedText | undefined, lang: Lang): string {
  if (v === undefined) return "";
  if (typeof v === "string") return v;
  return (lang === "hi" ? v.hi : undefined) ?? v.en;
}

const href = z.string().max(500);
const hrefLabel = z.object({ label: L, href });
/** A header menu link. Sub-links (up to 8) turn it into a drop-down on laptops and an indented list on phones. */
const navItem = hrefLabel.extend({ children: z.array(hrefLabel).max(8).default([]) });

export const blockSchemas = {
  header: z.object({
    tagline: L.optional(),
    nav: z.array(navItem).max(12).default([]),
    announcements: z.array(L).max(8).default([]),
    whatsappNumber: z.string().max(20).optional(),
    bilingual: z.boolean().default(true),
    /** Flagship utility strip. All optional so existing blocks keep parsing. */
    phone: z.string().max(30).optional(),
    admissionTicker: L.optional(),
    affiliationNo: z.string().max(40).optional(),
    utility: z.boolean().default(true),
  }),
  hero: z.object({
    headline: L, subheadline: L.optional(), ctaLabel: L.optional(), ctaHref: href.optional(),
    imageKey: z.string().max(300).optional(), imageAlt: z.string().max(200).default(""),
    stats: z.array(z.object({ value: z.string().max(20), label: L })).max(4).default([]),
    highlights: z.array(L).max(6).default([]),
    /** Moving photos at the top of the home page: up to six, crossfading with a slow zoom. */
    slides: z.array(z.object({ key: z.string().max(300), alt: z.string().max(200).default(""), caption: Ls(60).optional() })).max(10).default([]),
    /** A phrase from the headline to pick out in the accent colour, such as "Bright Minds". */
    accent: L.optional(),
    /** One line under the school name in the hero badge, such as the school motto. */
    motto: L.optional(),
    /** A quiet announcement above the hero (in place of a pop-up), such as "Admissions open for 2027–28". */
    announcement: z.object({ label: L, href: href.optional() }).optional(),
  }),
  principal_desk: z.object({
    name: z.string().max(120), title: Ls(120).default("Principal"),
    message: L, credentials: z.array(Ls(160)).max(8).default([]), portraitKey: z.string().max(300).optional(),
    vision: L.optional(), mission: L.optional(),
    leadership: z.array(z.object({ name: z.string().max(120), role: Ls(120), bio: L.optional() })).max(6).default([]),
    /** A heading for the welcome or about section, such as "Where every child is known by name" (pre-school sites). */
    heading: L.optional(),
  }),
  academics: z.object({
    stages: z.array(z.object({
      id: z.string().regex(/^[a-z0-9-]{2,30}$/), label: L, summary: L.optional(), subjects: z.array(Ls(80)).max(30).default([]),
      grades: z.string().max(40).optional(),
    })).min(1).max(8),
    highlights: z.array(L).max(8).default([]),
    /** Pre-school sites: why parents choose the school, a day at school, and the activities children do. */
    why: z.array(z.object({ title: L, text: L.optional() })).max(8).default([]),
    day: z.array(z.object({ time: z.string().max(20), title: L, text: L.optional() })).max(10).default([]),
    activities: z.array(z.object({ title: L, text: L.optional(), /** When it meets, such as "Mon, Wed, Fri". */ when: z.string().max(40).optional(), tags: z.array(z.string().max(30)).max(6).default([]) })).max(8).default([]),
  }),
  notice_board: z.object({
    notices: z.array(z.object({
      id: z.string().max(60), title: L, date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      category: z.string().max(40), classes: z.array(z.string().max(20)).max(20).default([]),
      pinned: z.boolean().default(false), url: href.optional(),
    })).max(200),
  }),
  cbse_disclosure: z.object({ heading: L.optional(), intro: L.optional() }),
  admissions: z.object({
    eligibility: L, ageCriteria: z.array(z.object({ grade: z.string().max(30), minAge: Ls(40) })).max(20).default([]),
    steps: z.array(L).max(10).default([]), feeOverview: z.array(z.object({ grade: z.string().max(30), fee: Ls(60) })).max(20).default([]),
    classesOpen: z.array(z.string().max(20)).max(20).default([]),
    /** Questions parents often ask, with the school's answers. */
    faq: z.array(z.object({ q: L, a: L })).max(12).default([]),
  }),
  faculty: z.object({
    members: z.array(z.object({ name: z.string().max(120), role: Ls(120), qualification: z.string().max(160).optional(), subject: Ls(80).optional() })).max(100),
    achievements: z.array(z.object({ title: L, year: z.string().max(10) })).max(30).default([]),
    toppers: z.array(z.object({ name: z.string().max(120), exam: Ls(40), score: z.string().max(20), year: z.string().max(10), note: Ls(120).optional() })).max(24).default([]),
    testimonials: z.array(z.object({ quote: L, name: Ls(120), relation: Ls(80).optional() })).max(12).default([]),
    /** Former students the school may name, with their consent: batch and what they do now. */
    alumni: z.array(z.object({ name: z.string().max(120), batch: z.string().max(30), text: L })).max(12).default([]),
  }),
  gallery: z.object({
    heading: L.optional(),
    facilities: z.array(z.object({ id: z.string().regex(/^[a-z0-9-]{2,30}$/), label: L, summary: L })).max(8).default([]),
    /** Photos picked for the moving strip, besides the consented media library. */
    photos: z.array(z.object({ key: z.string().max(300), alt: z.string().max(200).default(""), caption: Ls(60).optional() })).max(24).default([]),
    /** A YouTube campus tour. The player loads on YouTube only when a visitor clicks, so the page stays light. */
    videoUrl: z.string().max(200).regex(/^https:\/\/(www\.)?(youtube\.com\/watch\?v=|youtu\.be\/)[\w-]{6,20}$/).optional(),
    videoTitle: L.optional(),
  }),
  footer: z.object({
    transport: z.object({ summary: L, safetyPoints: z.array(L).max(10).default([]) }).optional(),
    contact: z.object({
      address: z.string().max(300), phone: z.string().max(30).optional(), email: z.string().max(120).optional(), mapUrl: href.optional(),
      /** Office hours, such as "Mon to Sat, 8:30am to 4:00pm". */
      hours: z.string().max(80).optional(),
    }),
    legalLinks: z.array(hrefLabel).max(8).default([]),
    social: z.array(z.object({ label: z.string().max(30), href })).max(6).default([]),
  }),
} as const;

export type BlockType = keyof typeof blockSchemas;
export const BLOCK_TYPES = Object.keys(blockSchemas) as BlockType[];
export type BlockContent<T extends BlockType> = z.infer<(typeof blockSchemas)[T]>;

/** Plugin that must be active for a block to render. Everything also needs website_core. */
export const BLOCK_PLUGIN: Record<BlockType, PluginKey> = {
  header: "website_core", hero: "website_core", principal_desk: "website_core", academics: "website_core",
  notice_board: "website_core", cbse_disclosure: "cbse_disclosure", admissions: "website_core",
  faculty: "website_core", gallery: "website_core", footer: "website_core",
};

export interface BlockRow {
  id: string;
  blockType: string;
  variant: string | null;
  position: number;
  enabled: boolean;
  content: unknown;
}

export interface RenderableBlock<T extends BlockType = BlockType> {
  id: string; type: T; variant: string | null; content: BlockContent<T>;
}

/**
 * The entitlement-aware selection step behind BlockRenderer. A block renders only if it is
 * enabled, its plugin (and website_core) is active, and its content passes the schema.
 */
export function selectRenderableBlocks(rows: BlockRow[], isActive: (key: PluginKey) => boolean): RenderableBlock[] {
  if (!isActive("website_core")) return [];
  const out: RenderableBlock[] = [];
  for (const r of [...rows].sort((a, b) => a.position - b.position)) {
    if (!r.enabled || !(r.blockType in blockSchemas)) continue;
    const type = r.blockType as BlockType;
    if (!isActive(BLOCK_PLUGIN[type])) continue;
    const parsed = blockSchemas[type].safeParse(r.content);
    if (!parsed.success) continue; // a malformed block never takes the page down
    out.push({ id: r.id, type, variant: r.variant, content: parsed.data as never });
  }
  return out;
}
