import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("academic_intel:read", "core.academic_intelligence", async ({ url, ctx, svc }) =>
  json(await svc.academic.competencies.list(ctx, pickFilters(url, ["framework_id", "class_id", "subject_id", "topic_id"]), pageFrom(url))));

export const POST = tenantRoute("academic_intel:curriculum_manage", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.competencies.create(ctx, await readJson(req)), 201));
