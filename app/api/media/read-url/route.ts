import { authorizeMediaStaff } from "@/lib/media/access";
import { getMediaProvider, MediaPolicyError } from "@/lib/storage/mediaProvider";
import { createAdminClient } from "@/lib/supabase/admin";

/** Short-lived (<=15 min) signed read URL for a private object of the caller's own tenant. */
export async function GET(request: Request) {
  const auth = await authorizeMediaStaff();
  if (!auth.ok) return Response.json({ error: "forbidden" }, { status: auth.status });
  const key = new URL(request.url).searchParams.get("key") ?? "";
  // A Module 25 file is opened only through Module 25 (per-document decision, 60-second links for restricted files, access log). Its key is visible inside
  // every signed link, so this route must never sign one again. Fails closed: if the lookup cannot be made, nothing is signed.
  const managed = await createAdminClient().rpc("docs_storage_key_managed_v1", { p_tenant_id: auth.tenantId, p_storage_key: key });
  if (managed.error || typeof managed.data !== "boolean") return Response.json({ error: "unavailable" }, { status: 503 });
  if (managed.data) return Response.json({ error: "not_found" }, { status: 404 });
  try {
    const url = await getMediaProvider().presignRead({ tenantId: auth.tenantId, key, expiresIn: 300 });
    return Response.json({ url, expiresIn: 300 }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof MediaPolicyError) return Response.json({ error: "forbidden" }, { status: 403 });
    throw e;
  }
}
