import { z } from "zod";

export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "use YYYY-MM-DD").refine((s) => !Number.isNaN(Date.parse(s)), "invalid date");

/** Accepts 9876543210, 09876543210, 91 9876543210 or +91-9876543210 and returns +919876543210. Anything else is rejected. */
export function normalizeIndianMobile(raw: string): string | null {
  const d = raw.replace(/[\s\-().]/g, "");
  const m = /^(?:\+?91|0)?([6-9]\d{9})$/.exec(d);
  return m ? `+91${m[1]}` : null;
}

export const phone = z.string().trim().transform((v, ctx) => {
  const n = normalizeIndianMobile(v);
  if (!n) { ctx.addIssue({ code: "custom", message: "enter a valid 10-digit Indian mobile number" }); return z.NEVER; }
  return n;
});

export const email = z.string().trim().toLowerCase().pipe(z.email());

export const pageQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).default(50),
  offset: z.coerce.number().int().min(0).default(0),
});
export type PageQuery = z.infer<typeof pageQuery>;

export interface Paged<T> { total: number; items: T[] }

export const uuid = z.uuid();

/** Drops undefined keys so a partial update only sends what the caller actually changed. */
export function defined<T extends Record<string, unknown>>(o: T): Partial<T> {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;
}
