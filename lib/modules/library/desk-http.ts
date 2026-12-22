import "server-only";
import type { Role } from "@/lib/auth/rbac";
import { extractAndHashClientIp } from "@/lib/modules/campus-ops/shared";
import { createAdminClient } from "@/lib/supabase/admin";
import { createLibraryDesk } from "./desk";

/** Shared by the library routes: the signed-in person as the desk wants them, the desk itself, and the query string as a plain object. */
export const deskCtx = (ctx: { tenantId: string; userId: string; role: Role }) => ({ tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role });
export const deskFor = (req: Request) => createLibraryDesk(createAdminClient() as never, { ipHash: extractAndHashClientIp(req) });
export const queryOf = (req: Request): Record<string, string> => Object.fromEntries(new URL(req.url).searchParams.entries());
