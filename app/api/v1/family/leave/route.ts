import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { ctxOf, familyFor, queryParam } from "@/lib/modules/family/http";

/** Leave requests for one child (the guardian's own view, or the child's). */
export const GET = tenantRoute("portal:read", "core.portals", async ({ req, ctx }) => json(await familyFor().leave.list(ctxOf(ctx), queryParam(req, "student_id") ?? "")));

/** A guardian asks the school for leave for a child they are linked to. Safe to retry with the same Idempotency-Key. */
export const POST = tenantRoute("attendance:read_own_children", "core.portals", async ({ req, ctx }) =>
  json(await familyFor().leave.create(ctxOf(ctx), await readJson(req), req.headers.get("idempotency-key")), 201));
