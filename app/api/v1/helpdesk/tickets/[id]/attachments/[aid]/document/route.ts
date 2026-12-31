import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { HDK_PERM, PLUGIN, actorOf, hdkFor } from "@/lib/modules/helpdesk/http";

export const GET = tenantRoute<{ id: string; aid: string }>(HDK_PERM, PLUGIN, async ({ ctx, params }) => json(await hdkFor().attachmentDocument(actorOf(ctx), params.id, params.aid)));
