import { redirect } from "next/navigation";
import { requireAdmin } from "@/lib/admin/server";

export const dynamic = "force-dynamic";

/** "View your website" from any office menu: the signed-in school's own public site. The school comes from the session only. */
export default async function SchoolWebsite() {
  const ctx = await requireAdmin("/admin/website");
  redirect(`/s/${encodeURIComponent(ctx.tenantSlug)}`);
}
