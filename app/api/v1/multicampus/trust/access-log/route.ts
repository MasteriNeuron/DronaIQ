import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

/** The school's own record of every use of a trust grant on its data: trust, user, grant, level, campus scope and time. Never any figure or student data. */
export const GET = tenantRoute("campus:manage", "core.multicampus", async ({ ctx, svc }) => json(await svc.multicampus.trustAccessLog(ctx)));
