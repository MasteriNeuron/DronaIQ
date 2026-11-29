import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom, readJson } from "@/lib/api/errors";
import { pickFilters } from "@/lib/modules/academic-intelligence/query";

const KINDS = ["framework", "chapter", "topic"] as const;

export const GET = tenantRoute("academic_intel:read", "core.academic_intelligence", async ({ url, ctx, svc }) => {
  const kind = url.searchParams.get("kind") ?? "framework";
  if (!(KINDS as readonly string[]).includes(kind)) return json({ error: "invalid_value" }, 422);
  return json(await svc.academic.curriculum.list(ctx, kind, pickFilters(url, ["framework_id", "class_id", "subject_id", "chapter_id"]), pageFrom(url)));
});

export const POST = tenantRoute("academic_intel:curriculum_manage", "core.academic_intelligence", async ({ req, ctx, svc }) => json(await svc.academic.curriculum.upsert(ctx, await readJson(req)), 201));
