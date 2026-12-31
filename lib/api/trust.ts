import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { createTrustService, type TrustService } from "@/lib/modules/multicampus/service";
import type { Rpc } from "@/lib/db/rpc";
import { ApiError, errorResponse, isSameOriginWrite } from "./errors";

const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export interface TrustEnv<P> { req: Request; url: URL; userId: string; trust: TrustService; params: P }

/**
 * Wraps a trust-side (group) route. A trust member has NO school membership, so tenantRoute does not apply. The caller is the
 * server-validated session user; every trust function in the database then checks that this user is an active member of the named
 * trust, and every read of a school's figures needs a grant from that school. The trust id in the path is never trusted on its own.
 */
export function trustRoute<P = Record<string, never>>(handler: (env: TrustEnv<P>) => Promise<Response>) {
  return async (req: Request, next?: { params: Promise<P> }): Promise<Response> => {
    try {
      if (WRITES.has(req.method) && !isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
      const user = await getAuthenticatedUser();
      if (!user) throw new ApiError(401, "unauthenticated");
      const params = ((next?.params ? await next.params : undefined) ?? {}) as P;
      const id = (params as { trustId?: string }).trustId;
      if (id !== undefined && !/^[0-9a-f-]{36}$/.test(id)) throw new ApiError(400, "invalid_request");
      return await handler({ req, url: new URL(req.url), userId: user.id, trust: createTrustService(createAdminClient() as unknown as Rpc), params });
    } catch (e) {
      return errorResponse(e);
    }
  };
}
