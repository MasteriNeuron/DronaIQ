import "server-only";
import { headers } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { getServerPortalSession, sessionCan } from "@/lib/portal/serverSession";
import { createAdminClient } from "@/lib/supabase/admin";
import { supabaseTenantStore } from "@/lib/tenant/store";
import { canonicalOrigin } from "@/lib/seo/site";
import { getMediaProvider } from "@/lib/storage/mediaProvider";
import { logoKeyFor, type PhotoResolver } from "./cards";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (v: string | null | undefined): v is string => typeof v === "string" && UUID.test(v);

/**
 * Gate for every card print page. Signed out goes to login; anyone without credentials:manage, an unknown school or a bad id is a plain 404.
 * The school comes from the session membership, never from the URL, and the QR points at that school's own public address.
 */
export async function requireCardOffice(returnTo: string) {
  void (await headers()); // reads request headers, so these pages are never cached
  const session = await getServerPortalSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(returnTo)}`);
  if (!sessionCan(session, "credentials:manage")) notFound();
  const tenant = await supabaseTenantStore.findTenantById(session.tenantId);
  if (!tenant) notFound();
  const photo: PhotoResolver = async (key) => {
    try { return await getMediaProvider().presignRead({ tenantId: tenant.id, key, expiresIn: 600 }); } catch { return null; }
  };
  const brandConfig = tenant.brandConfig as Record<string, unknown>;
  const logoKey = logoKeyFor(tenant.id, brandConfig);
  const logoUrl = logoKey ? await photo(logoKey) : null;
  return { session, db: createAdminClient(), tenant: { id: tenant.id, name: tenant.name, brandConfig, themeId: tenant.themeId, logoUrl, viewerUserId: session.userId }, origin: canonicalOrigin(tenant), photo };
}
