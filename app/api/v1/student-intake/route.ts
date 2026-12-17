import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";

const STATUSES = new Set(["submitted", "verified", "approved", "rejected"]);

/** The student details queue this person may see: a class teacher their own sections, the office every section. */
export const GET = tenantRoute(["student_intake:verify", "admissions:enroll"], "core.sis", async ({ url, ctx, svc }) => {
  const status = url.searchParams.get("status") ?? undefined;
  const sectionId = url.searchParams.get("section_id") ?? undefined;
  return json({ items: await svc.intake.list(ctx, { status: status && STATUSES.has(status) ? status : undefined, sectionId: sectionId && /^[0-9a-f-]{36}$/.test(sectionId) ? sectionId : undefined }) });
});
