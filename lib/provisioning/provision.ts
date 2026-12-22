import { z } from "zod";
import { PLUGIN_KEYS, type PluginKey } from "@/lib/plugins/keys";
import { BLOCK_TYPES, blockSchemas, type BlockType } from "@/lib/site/blocks";
import { APPENDIX_IX_SKELETON } from "@/lib/cbse/appendixIx";
import { flagshipBlocks, preschoolExtra } from "./flagship";

export const THEME_IDS = ["evergreen-heritage", "royal-oxford", "gurukul-terracotta", "linear-slate", "scholar-burgundy"] as const;

const BlockInput = z.object({
  block_type: z.enum(BLOCK_TYPES as [BlockType, ...BlockType[]]), variant: z.string().max(30).nullable().optional(),
  position: z.number().int().default(0), enabled: z.boolean().default(true), content: z.record(z.string(), z.unknown()),
});
const PageInput = z.object({
  slug: z.string().max(80), title: z.string().min(1).max(120), seo: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(["draft", "published"]).default("published"), show_in_nav: z.boolean().default(false), sort_order: z.number().int().default(0),
  blocks: z.array(BlockInput).default([]),
});
const DisclosureInput = z.object({
  section: z.enum(["general_information", "documents_and_information", "results_and_academics", "staff_teaching", "school_infrastructure"]),
  item_key: z.string(), label: z.string(), value: z.string().nullable().optional(), document_url: z.string().nullable().optional(),
  self_attested: z.boolean().optional(), issued_on: z.string().nullable().optional(), expiry_date: z.string().nullable().optional(), display_order: z.number().int().optional(),
});
const MediaInput = z.object({
  file: z.string().regex(/^public\/[\w.-]+$|^private\/[\w.-]+$/), kind: z.enum(["image", "video"]).optional(), album: z.string().optional(),
  caption: z.string().optional(), alt_text: z.string().optional(), contains_students: z.boolean().optional(),
  parental_consent_verified: z.boolean().optional(), is_public: z.boolean().optional(), sort_order: z.number().int().optional(),
});

export const ProvisionInputSchema = z.object({
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/),
  name: z.string().min(2).max(160), board: z.enum(["CBSE", "ICSE", "STATE", "IB"]),
  institutionType: z.enum(["k12_school", "college"]).default("k12_school"),
  city: z.string().optional(), state: z.string().optional(), studentBand: z.string().optional(),
  themeId: z.enum(THEME_IDS).default("evergreen-heritage"), status: z.enum(["trial", "active"]).default("trial"),
  plugins: z.array(z.enum(PLUGIN_KEYS)).default([]), planTier: z.enum(["trial", "starter", "pro", "enterprise"]).default("trial"),
  customDomain: z.string().toLowerCase().optional(),
  contact: z.object({ address: z.string(), phone: z.string().optional(), email: z.string().optional(), whatsapp: z.string().optional() }),
  brandConfig: z.record(z.string(), z.unknown()).default({}),
  principalName: z.string().optional(),
  /** Trial length in days: entitlements expire (valid_until) this long after provisioning. HQ can extend it. */
  trialDays: z.number().int().min(1).max(365).optional(),
  overrides: z.object({
    pages: z.array(PageInput).optional(), globalBlocks: z.array(BlockInput).optional(),
    disclosures: z.array(DisclosureInput).optional(), media: z.array(MediaInput).optional(),
  }).default({}),
  actor: z.object({ userId: z.string().uuid().optional(), role: z.string().optional() }).default({}),
  ipHash: z.string().optional(),
});
export type ProvisionInput = z.input<typeof ProvisionInputSchema>;

export class ProvisionValidationError extends Error {
  constructor(readonly issues: string[]) { super(`Invalid provisioning input:\n- ${issues.join("\n- ")}`); this.name = "ProvisionValidationError"; }
}

type Block = z.infer<typeof BlockInput>;
type Page = z.infer<typeof PageInput>;
type Parsed = z.output<typeof ProvisionInputSchema>;

/** Default site, built purely from configuration: the same flagship template produces every school's website. */
export function defaultSite(i: Parsed, plugins: Set<PluginKey>): { pages: Page[]; globalBlocks: Block[] } {
  const { homeBlocks, globalBlocks } = flagshipBlocks({
    name: i.name, board: i.board, city: i.city, state: i.state, principalName: i.principalName, contact: i.contact,
    hasCbse: plugins.has("cbse_disclosure"), hasCrm: plugins.has("admission_crm"),
    ...((i.brandConfig as { schoolKind?: string }).schoolKind === "preschool" ? { extra: preschoolExtra({ name: i.name }) } : {}),
  });
  return {
    pages: [{ slug: "", title: "Home", seo: { description: `${i.name}, ${i.city ?? ""} ${i.state ?? ""}`.trim() }, status: "published", show_in_nav: false, sort_order: 0, blocks: homeBlocks }],
    globalBlocks,
  };
}

export function buildProvisionPayload(raw: ProvisionInput) {
  const res = ProvisionInputSchema.safeParse(raw);
  if (!res.success) throw new ProvisionValidationError(res.error.issues.map((e) => `${e.path.join(".")}: ${e.message}`));
  const i = res.data;
  const plugins = new Set<PluginKey>(["website_core", ...i.plugins]);

  const site = i.overrides.pages || i.overrides.globalBlocks
    ? { pages: i.overrides.pages ?? [], globalBlocks: i.overrides.globalBlocks ?? [] }
    : defaultSite(i, plugins);

  // Validate every block's content against its schema BEFORE touching the database.
  const issues: string[] = [];
  const check = (b: Block, where: string) => {
    const r = blockSchemas[b.block_type].safeParse(b.content);
    if (!r.success) issues.push(...r.error.issues.map((e) => `${where}/${b.block_type}.${e.path.join(".")}: ${e.message}`));
  };
  site.globalBlocks.forEach((b) => check(b, "global"));
  site.pages.forEach((p) => p.blocks.forEach((b) => check(b, `page:${p.slug || "home"}`)));
  if (issues.length) throw new ProvisionValidationError(issues);

  const disclosures = i.overrides.disclosures ??
    (plugins.has("cbse_disclosure")
      ? APPENDIX_IX_SKELETON.flatMap((s, si) => s.items.map(([key, label], n) => ({ section: s.section as never, item_key: key, label, value: null, display_order: si * 100 + n })))
      : []);

  return {
    tenant: {
      slug: i.slug, name: i.name, board: i.board, institution_type: i.institutionType, city: i.city, state: i.state,
      student_band: i.studentBand, status: i.status, theme_id: i.themeId, custom_domain: i.customDomain,
      brand_config: { ...i.brandConfig, contact: i.contact },
    },
    entitlements: [...plugins].map((plugin_key) => ({
      plugin_key, enabled: true, plan_tier: i.planTier,
      ...(i.trialDays ? { valid_until: new Date(Date.now() + i.trialDays * 86_400_000).toISOString() } : {}),
    })),
    pages: site.pages, global_blocks: site.globalBlocks, disclosures, media: i.overrides.media ?? [],
    actor: { user_id: i.actor.userId, role: i.actor.role ?? "system" }, ip_hash: i.ipHash,
  };
}

type Rpc = { rpc(fn: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }> };

/** Atomic: one RPC / one transaction. Returns the new tenant id. */
export async function provisionTenant(client: Rpc, input: ProvisionInput): Promise<string> {
  const payload = buildProvisionPayload(input);
  const { data, error } = await client.rpc("provision_tenant", { p_payload: payload });
  if (error) throw new Error(error.code === "23505" ? `A tenant with that slug or domain already exists` : `provisioning failed: ${error.message}`);
  return data as string;
}
