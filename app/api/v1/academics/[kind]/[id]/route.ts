import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { KIND_BY_SEGMENT } from "@/lib/modules/academics/schemas";
import { uuid } from "@/lib/modules/common";

const parse = (p: { kind: string; id: string }) => {
  const kind = KIND_BY_SEGMENT[p.kind];
  if (!kind || !uuid.safeParse(p.id).success) throw new ApiError(404, "not_found");
  return { kind, id: p.id };
};

export const PATCH = tenantRoute<{ kind: string; id: string }>("academics:manage", "core.academics", async ({ req, ctx, svc, params }) => {
  const { kind, id } = parse(params);
  return json(await svc.academics.update({ tenantId: ctx.tenantId, userId: ctx.userId }, kind, id, await readJson(req)));
});

export const DELETE = tenantRoute<{ kind: string; id: string }>("academics:manage", "core.academics", async ({ ctx, svc, params }) => {
  const { kind, id } = parse(params);
  await svc.academics.remove({ tenantId: ctx.tenantId, userId: ctx.userId }, kind, id);
  return json({ ok: true });
});
