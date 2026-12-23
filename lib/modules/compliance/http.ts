import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { createComplianceService } from "./service";

export const cmpFor = () => createComplianceService(createAdminClient() as never);
export const actorOf = (ctx: { tenantId: string; userId: string }) => ({ tenantId: ctx.tenantId, userId: ctx.userId });
export const queryOf = (req: Request): Record<string, string | undefined> => Object.fromEntries(new URL(req.url).searchParams.entries());
/**
 * Every Module 37 route needs a signed-in member of the school. These two permissions are held by staff, parents and students; they are the door, not the authority.
 * The database then checks the person's real compliance duty (given by the school, never implied by a teaching, administrative or principal role), their campus (M28) and,
 * for every framework, obligation, evidence item, assessment, finding, action, risk and report, that this person may reach that exact record.
 */
export const CMP_PERM = ["notifications:read", "portal:read"] as const;
/** Same activation as the other school modules: the core RBAC layer. */
export const PLUGIN = "core.rbac" as const;
