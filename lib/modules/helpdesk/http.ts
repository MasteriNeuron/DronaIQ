import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createHelpdeskService } from "./service";

export const hdkFor = () => createHelpdeskService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every Module 38 route needs a signed-in member of the school. These two permissions are held by staff, parents and students; they are the door, not the authority.
 * The database then decides the person's requester kind from the school's own records (staff, M4 guardian, M3 student), their helpdesk duty (never implied by a principal,
 * administrator or teaching role), their campus (M28) and queue, and whether this exact ticket, article, attachment or report is theirs to see.
 */
export const HDK_PERM = ["notifications:read", "portal:read"] as const;
/** Same activation as the other school modules: the core RBAC layer. */
export const PLUGIN = "core.rbac" as const;
