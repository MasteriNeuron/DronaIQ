import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

type P = { id: string };
export const POST = tenantRoute<P>("campus:manage", "core.multicampus", async ({ ctx, svc, params }) => { await svc.multicampus.setPrimary(ctx, params.id); return json({ ok: true }); });
