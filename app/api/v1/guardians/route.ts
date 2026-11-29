import { tenantRoute } from "@/lib/api/v1";
import { json, pageFrom } from "@/lib/api/errors";

export const GET = tenantRoute("sis:read", "core.sis", async ({ url, ctx, svc }) =>
  json(await svc.sis.listGuardians(ctx.tenantId, url.searchParams.get("q") ?? undefined, pageFrom(url))));
