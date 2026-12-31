import { z } from "zod";

/** Shapes only. The database decides which report a role may run, which parameters each report takes, and what is shown or withheld. */
export const idParam = z.string().uuid();
const key = z.string().regex(/^[a-z_]{2,40}$/, "invalid report key");
const scalar = z.union([z.string().max(100), z.number(), z.boolean(), z.null()]);
export const paramsSchema = z.record(z.string().max(40), scalar).default({});
const format = z.enum(["csv", "xlsx"]);
const role = z.string().regex(/^[a-z_]{3,30}$/);

export const runBody = z.object({ report_key: key, params: paramsSchema, use_cache: z.boolean().default(true) }).strict();
export const exportBody = z.object({ report_key: key, params: paramsSchema, format }).strict();
export const dashboardQuery = z.object({ campus_id: z.string().uuid().optional() }).strict();

export const savedBody = z.object({
  name: z.string().trim().min(2).max(120),
  report_key: key,
  params: paramsSchema,
  shared_roles: z.array(role).max(8).default([]),
  expected_version: z.number().int().min(1).optional(),
}).strict();
export const savedRunBody = z.object({ format: format.optional() }).strict();

export const scheduleBody = z.object({
  saved_id: z.string().uuid(),
  cadence: z.enum(["daily", "weekly", "monthly"]),
  weekday: z.number().int().min(1).max(7).nullable().default(null),
  month_day: z.number().int().min(1).max(28).nullable().default(null),
  hour_ist: z.number().int().min(0).max(23).default(7),
  format: format.default("csv"),
}).strict();
export const scheduleActiveBody = z.object({ active: z.boolean() }).strict();

export const runsQuery = z.object({ limit: z.coerce.number().int().min(1).max(200).optional(), format: format.optional() });
export const auditQuery = z.object({ from: z.string().datetime().optional(), to: z.string().datetime().optional(), limit: z.coerce.number().int().min(1).max(500).optional() });
