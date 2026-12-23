import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { PLUGIN, SUPPORT_PERM, actorOf, queryOf, supportFor } from "@/lib/modules/student-support/http";

export const GET = tenantRoute(SUPPORT_PERM, PLUGIN, async ({ req, ctx }) => json(await supportFor().supportDocuments(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(SUPPORT_PERM, PLUGIN, async ({ req, ctx }) => json(await supportFor().linkSupportDocument(actorOf(ctx), await readJson(req))));
