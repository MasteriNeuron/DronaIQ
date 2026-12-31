import { z } from "zod";

export const locale = z.string().regex(/^[a-z]{2}(-[A-Z]{2})?$/).default("en");
const uuid = z.string().uuid();

/** Block shape only; the database validates block types and rejects unsafe content again before anything is stored or published. */
export const blockInput = z.object({
  block_type: z.string().min(1).max(40),
  variant: z.string().max(40).nullish(),
  position: z.number().int().min(0).max(1000).optional(),
  enabled: z.boolean().optional(),
  content: z.record(z.string(), z.unknown()),
}).strict();

export const createRevisionInput = z.object({
  page_id: uuid, locale, title: z.string().trim().min(1).max(200),
  seo: z.record(z.string(), z.unknown()).default({}),
  blocks: z.array(blockInput).max(60),
  base_revision_id: uuid.nullish(),
}).strict();

export const decisionInput = z.object({ note: z.string().trim().max(1000).optional() }).strict();
export const emergencyInput = z.object({ reason: z.string().trim().min(10).max(500) }).strict();
export const scheduleInput = z.object({ publish_at: z.string().datetime(), unpublish_at: z.string().datetime().nullish() }).strict();
export const unpublishInput = z.object({ locale, reason: z.string().trim().max(500).optional() }).strict();
export const rollbackInput = z.object({ locale, to_revision_id: uuid, reason: z.string().trim().min(5).max(500) }).strict();
export const renameInput = z.object({ slug: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*(\/[a-z0-9]+(-[a-z0-9]+)*)*$/).max(120) }).strict();
export const redirectInput = z.object({
  from_path: z.string().regex(/^\/[a-z0-9/_-]*$/).max(200), to_path: z.string().max(300),
  status_code: z.union([z.literal(301), z.literal(302), z.literal(307), z.literal(308)]).default(301),
  active: z.boolean().default(true), reason: z.string().max(200).optional(),
}).strict();

/** Public enquiry: the same fields the form posts today, plus optional attribution. Unknown keys are dropped by the database. */
export const utmInput = z.object({
  source: z.string().max(100).optional(), medium: z.string().max(100).optional(), campaign: z.string().max(100).optional(),
  term: z.string().max(100).optional(), content: z.string().max(100).optional(),
});
