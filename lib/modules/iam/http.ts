import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createIamService } from "./service";

export const iamFor = () => createIamService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
