import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

/** Assign a school-level book to a campus (once). */
export const POST = tenantRoute<{ id: string }>("campus_life:approve", "core.campus_life", async ({ req, ctx, params }) =>
  json(await deskFor(req).setBookCampus(deskCtx(ctx), params.id, await readJson(req))));
