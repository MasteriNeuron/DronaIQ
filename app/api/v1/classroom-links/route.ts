import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClassroomLinksService } from "@/lib/modules/classroom-links/service";

export const GET = tenantRoute("classroom:read", "core.campus_ops", async ({ url, ctx }) =>
  json({ items: await createClassroomLinksService(createAdminClient()).list({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, { class_id: url.searchParams.get("class_id") ?? undefined, section_id: url.searchParams.get("section_id") ?? undefined }) }));

export const POST = tenantRoute("classroom:manage", "core.campus_ops", async ({ req, ctx }) =>
  json(await createClassroomLinksService(createAdminClient()).create({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role }, await readJson(req), extractAndHashClientIp(req)), 201));
