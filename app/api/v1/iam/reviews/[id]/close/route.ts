import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const POST = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ ctx, params }) => json(await iamFor().closeReview(actorOf(ctx), params.id)));
