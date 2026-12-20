import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import * as S from "@/lib/modules/multicampus/service";

type P = { id: string };
export const PATCH = tenantRoute<P>("campus:manage", "core.multicampus", async ({ req, ctx, svc, params }) => {
  await svc.multicampus.updateCampus(ctx, params.id, S.campusUpdateSchema.parse(await readJson(req)));
  return json({ ok: true });
});
