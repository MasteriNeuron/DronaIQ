import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createWorkflowService } from "./service";

export const workflowFor = () => createWorkflowService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/** Routes for people who build and watch automation. The database also enforces the real roles (principal or super admin author; admin staff watch). */
export const ADMIN_PERM = "invites:manage" as const;
/** Routes every staff member and parent portal user may call about their own approvals, tasks and delegations. */
export const SELF_PERMS = ["notifications:read", "portal:read"] as const;
export const PLUGIN = "core.rbac" as const;
