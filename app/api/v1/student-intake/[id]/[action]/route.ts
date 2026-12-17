import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";

const Verify = z.object({ data: z.unknown().optional() }).strict();
const Reject = z.object({ reason: z.string().trim().min(3).max(300) }).strict();
const Approve = z.object({ admission_no: z.string().trim().min(1).max(32).regex(/^[A-Za-z0-9][A-Za-z0-9/_-]*$/), roll_no: z.number().int().min(1).max(9999).nullable().optional() }).strict();

/** verify (check 1, class teacher or office), reject, approve (check 2, a different person with admissions:enroll). */
export const POST = tenantRoute<{ id: string; action: string }>(["student_intake:verify", "admissions:enroll"], "core.sis", async ({ req, ctx, svc, params }) => {
  if (!/^[0-9a-f-]{36}$/.test(params.id)) throw new ApiError(404, "not_found");
  const body = await readJson(req);
  if (params.action === "verify") { await svc.intake.verify(ctx, params.id, Verify.parse(body).data); return json({ ok: true }); }
  if (params.action === "reject") { await svc.intake.reject(ctx, params.id, Reject.parse(body).reason); return json({ ok: true }); }
  if (params.action === "approve") { const b = Approve.parse(body); return json(await svc.intake.approve(ctx, params.id, { admissionNo: b.admission_no, rollNo: b.roll_no ?? null })); }
  throw new ApiError(404, "not_found");
});
