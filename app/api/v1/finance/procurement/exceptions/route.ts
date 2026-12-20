import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { idOr404 } from "@/lib/modules/academic-intelligence/query";

export const GET = tenantRoute("procurement:indent_create", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.procurementControls.listExceptions(ctx, new URL(req.url).searchParams.get("status") ?? undefined)));

export const POST = tenantRoute("procurement:indent_create", "core.procurement", async ({ req, ctx, svc }) => json(await svc.intel.procurementControls.requestException(ctx, await readJson(req)), 201));
