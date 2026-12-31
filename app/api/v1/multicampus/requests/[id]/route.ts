import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { id: string };
/** Approving applies the change in the same transaction. The approver must be a different school-wide principal. */
export const POST = tenantRoute<P>("campus:approve", "core.multicampus", async ({ req, ctx, svc, params }) => json(await svc.multicampus.decide(ctx, params.id, S.decideSchema.parse(await readJson(req)))));
export const DELETE = tenantRoute<P>("campus:request", "core.multicampus", async ({ ctx, svc, params }) => { await svc.multicampus.cancel(ctx, params.id); return json({ ok: true }); });
