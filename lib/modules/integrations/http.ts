import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createIntegrationsService } from "./service";

export const integrationsFor = () => createIntegrationsService(createAdminClient() as never);
export const adminDb = () => createAdminClient() as never;
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/** Same gate as the other school administration routes; the database also enforces the real roles (super admin and principal configure; admin staff and the accountant view). */
export const ADMIN_PERM = "invites:manage" as const;
export const PLUGIN = "core.rbac" as const;
