import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

/** Migration worklist: every campus_code in other modules, and whether it resolves to a campus yet. */
export const GET = tenantRoute("campus:manage", "core.multicampus", async ({ ctx, svc }) => json({ items: await svc.multicampus.legacyCodes(ctx) }));
export const POST = tenantRoute("campus:manage", "core.multicampus", async ({ req, ctx, svc }) => { await svc.multicampus.setAlias(ctx, S.aliasSchema.parse(await readJson(req))); return json({ ok: true }, 201); });
