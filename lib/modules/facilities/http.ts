import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createFacilitiesService } from "./service";

export const facilitiesFor = () => createFacilitiesService(createAdminClient() as never);
export const ctxOf = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
