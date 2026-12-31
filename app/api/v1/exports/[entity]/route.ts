import { tenantRoute } from "@/lib/api/v1";
import { ApiError, filtersFrom } from "@/lib/api/errors";

const CSV = (name: string, body: string) => new Response(body, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}.csv"`, "Cache-Control": "no-store" } });

/** CSV export of students or staff. Medical notes and APAAR numbers are never exported. */
export const GET = tenantRoute<{ entity: string }>("bulk_import:run", "core.bulk_import", async ({ url, ctx, svc, params }) => {
  if (params.entity === "students") return CSV("students", await svc.bulk.exportStudents(ctx.tenantId, ctx.userId, filtersFrom(url, ["academic_session_id", "class_id", "section_id", "status", "apaar_status", "q", "campus_id"])));
  if (params.entity === "staff") return CSV("staff", await svc.bulk.exportStaff(ctx.tenantId, filtersFrom(url, ["q", "status", "staff_category"])));
  throw new ApiError(404, "not_found");
});
