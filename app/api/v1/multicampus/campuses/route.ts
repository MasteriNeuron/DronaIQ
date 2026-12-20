import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

export const GET = tenantRoute("campus:read", "core.multicampus", async ({ ctx, svc }) => json({ items: await svc.multicampus.campuses(ctx) }));
export const POST = tenantRoute("campus:manage", "core.multicampus", async ({ req, ctx, svc }) => json({ id: await svc.multicampus.createCampus(ctx, S.campusCreateSchema.parse(await readJson(req))) }, 201));
