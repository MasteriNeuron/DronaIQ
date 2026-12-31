import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { z } from "zod";

const body = z.object({ kind: z.enum(["read", "acknowledged"]).default("acknowledged") }).strict();
export const POST = tenantRoute<{ id: string }>("notifications:read", "core.messaging", async ({ req, ctx, params }) => {
  const b = body.parse(await readJson(req).catch(() => ({})));
  return json(await platform().acknowledge(ctxOf(ctx), params.id, b.kind));
});
