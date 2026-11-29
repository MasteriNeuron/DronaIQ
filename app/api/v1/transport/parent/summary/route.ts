import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

export const GET = tenantRoute("transport:parent_read", "transport_compliance", async ({ ctx, svc }) =>
  json(await svc.transport.parentSummary(ctx)));
