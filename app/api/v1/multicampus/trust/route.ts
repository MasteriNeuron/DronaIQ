import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

export const GET = tenantRoute("campus:manage", "core.multicampus", async ({ ctx, svc }) => json(await svc.multicampus.trustStatus(ctx)));
/** The school accepts or refuses a trust's proposal to link with it. */
export const POST = tenantRoute("campus:approve", "core.multicampus", async ({ req, ctx, svc }) => { await svc.multicampus.trustLinkDecide(ctx, S.linkDecideSchema.parse(await readJson(req)).accept); return json({ ok: true }); });
/** Ends the link at once and revokes every grant. The school keeps all of its data. */
export const DELETE = tenantRoute("campus:approve", "core.multicampus", async ({ ctx, svc }) => { await svc.multicampus.trustUnlink(ctx); return json({ ok: true }); });
