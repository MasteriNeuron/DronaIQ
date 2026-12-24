import { z } from "zod";
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const rangeQuery = z.object({ from: day, to: day });
export const topQuery = rangeQuery.extend({ dimension: z.enum(["page", "referrer", "campaign", "event", "device"]), limit: z.coerce.number().int().min(1).max(50).default(10) });
export const settingsInput = z.object({ mode: z.enum(["off", "aggregate_only", "consent_required"]), retention_days: z.number().int().min(30).max(730) }).strict();
