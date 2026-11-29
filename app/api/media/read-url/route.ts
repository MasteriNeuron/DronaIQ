import { authorizeMediaStaff } from "@/lib/media/access";
import { getMediaProvider, MediaPolicyError } from "@/lib/storage/mediaProvider";

/** Short-lived (<=15 min) signed read URL for a private object of the caller's own tenant. */
export async function GET(request: Request) {
  const auth = await authorizeMediaStaff();
  if (!auth.ok) return Response.json({ error: "forbidden" }, { status: auth.status });
  const key = new URL(request.url).searchParams.get("key") ?? "";
  try {
    const url = await getMediaProvider().presignRead({ tenantId: auth.tenantId, key, expiresIn: 300 });
    return Response.json({ url, expiresIn: 300 }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof MediaPolicyError) return Response.json({ error: "forbidden" }, { status: 403 });
    throw e;
  }
}
