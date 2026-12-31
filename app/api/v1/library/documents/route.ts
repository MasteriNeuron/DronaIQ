import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { deskCtx, deskFor, queryOf } from "@/lib/modules/library/desk-http";

export const GET = tenantRoute("campus_life:read", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).documents.list(deskCtx(ctx), queryOf(req))));
export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).documents.add(deskCtx(ctx), await readJson(req)), 201));
