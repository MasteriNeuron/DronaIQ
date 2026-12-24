import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute<{ id: string }>(HDK_PERM, PLUGIN, async ({ ctx, params }) => json(await hdkFor().attachments(actorOf(ctx), params.id)));
export const POST = tenantRoute<{ id: string }>(HDK_PERM, PLUGIN, async ({ req, ctx, params }) => json(await hdkFor().addAttachment(actorOf(ctx), params.id, await readJson(req))));
