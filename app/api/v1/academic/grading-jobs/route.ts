import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("academic_intel:read", "core.academic_intelligence", async ({ url, ctx, svc }) =>
  json(await svc.academic.grading.list(ctx, pickFilters(url, ["status", "section_id"]), pageFrom(url))));

export const POST = tenantRoute("academic_intel:evidence_write", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.grading.create(ctx, await readJson(req)), 201));
