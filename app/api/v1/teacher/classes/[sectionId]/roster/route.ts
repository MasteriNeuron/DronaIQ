import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { ctxOf, queryOf, teacherFor } from "@/lib/modules/teacher/http";

/** Students of one section the teacher teaches. The section is checked by the database, not trusted from the URL. */
export const GET = tenantRoute<{ sectionId: string }>("portal:read", "core.portals", async ({ req, ctx, params }) => json(await teacherFor().roster(ctxOf(ctx), params.sectionId, queryOf(req).date)));
