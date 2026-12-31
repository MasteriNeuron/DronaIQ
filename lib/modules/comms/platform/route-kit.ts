import "server-only";
import type { TenantContext } from "@/lib/auth/rbac";
import type { Rpc } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCommsPlatform } from "./service";

/** Shared by the /api/v1/comms/platform routes: the platform bound to the service client, and the verified caller as a plain context. */
export const platform = () => createCommsPlatform(createAdminClient() as unknown as Rpc);
export const ctxOf = (c: TenantContext) => ({ tenantId: c.tenantId, userId: c.userId, role: c.role });
