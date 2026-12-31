import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createFamilyService } from "./service";

export const familyFor = () => createFamilyService(createAdminClient() as never);
export const ctxOf = (ctx: { tenantId: string; userId: string; role: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
export const queryParam = (req: Request, name: string): string | null => new URL(req.url).searchParams.get(name);
