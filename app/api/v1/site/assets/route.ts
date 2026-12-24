import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createRuntimeAssetService } from "@/lib/modules/site-assets/runtime";
import { ASSET_CATEGORIES } from "@/lib/modules/site-assets/policy";

const Begin = z.object({
  category: z.enum(ASSET_CATEGORIES), filename: z.string().min(1).max(200), mime: z.string().max(60), size: z.number().int().positive().max(104_857_600),
  contains_students: z.boolean().optional(), alt_text: z.string().max(300).optional(),
}).strict();

/** Step 1 of an upload: register a PRIVATE asset and receive a short-lived upload link. Nothing here is public. */
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) =>
  json(await createRuntimeAssetService().beginUpload({ tenantId: ctx.tenantId, userId: ctx.userId }, Begin.parse(await readJson(req))), 201));

export const GET = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) => {
  const q = new URL(req.url).searchParams;
  const n = (k: string, d: number, max: number) => { const v = Number.parseInt(q.get(k) ?? "", 10); return Number.isInteger(v) && v >= 0 ? Math.min(v, max) : d; };
  const vis = z.enum(["private", "internal", "pending_publication", "approved_public", "archived", "rejected"]).nullable().parse(q.get("visibility"));
  return json({ items: await createRuntimeAssetService().list({ tenantId: ctx.tenantId, userId: ctx.userId }, vis, n("limit", 50, 100), n("offset", 0, 100000)) });
});
