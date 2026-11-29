import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";

export const POST = tenantRoute<{ id: string }>("messaging:moderate", "core.messaging", async ({ ctx, params, svc }) =>
  json(await svc.comms.preview(ctx, params.id)),
);
