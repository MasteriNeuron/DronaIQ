import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { deskCtx, deskFor } from "@/lib/modules/library/desk-http";

/** Raise a purchase indent in Module 17 for these books and keep the link. */
export const POST = tenantRoute("campus_life:manage", "core.campus_life", async ({ req, ctx }) => json(await deskFor(req).acquisitions.propose(deskCtx(ctx), await readJson(req)), 201));
