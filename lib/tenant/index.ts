import "server-only";
import { headers } from "next/headers";
import { createTenantResolver } from "./resolver";
import { supabaseTenantStore } from "./store";
import type { TenantContext } from "./types";

export const tenantResolver = createTenantResolver({ store: supabaseTenantStore });

/** Resolves the tenant for the current request from the Host header (server-only). */
export async function getTenantContext(): Promise<TenantContext | null> {
  const h = await headers();
  return tenantResolver.resolve(h.get("host"));
}
