import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("academic_intel:read", "core.academic_intelligence", async ({ url, ctx, svc }) =>
  json(await svc.academic.interventions.list(ctx, pickFilters(url, ["status", "section_id", "academic_session_id"]), pageFrom(url))));

/** Either a teacher-authored plan, or from_gap_id to get draft suggestions that still wait for approval. */
export const POST = tenantRoute("academic_intel:interventions_manage", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.interventions.create(ctx, await readJson(req)), 201));
