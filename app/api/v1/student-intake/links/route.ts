import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { SITE_URL } from "@/lib/marketing/site";
import { tenantById } from "@/lib/tenant/memo";

const Body = z.object({ section_id: z.uuid() }).strict();
const sectionParam = (url: URL) => { const s = url.searchParams.get("section_id"); if (!s || !/^[0-9a-f-]{36}$/.test(s)) throw new ApiError(400, "invalid_request"); return s; };

/** Makes a form link for one section. The token is shown once; only its hash is stored. */
export const POST = tenantRoute("student_intake:verify", "core.sis", async ({ req, ctx, svc }) => {
  const { section_id } = Body.parse(await readJson(req));
  const t = await tenantById(ctx.tenantId);
  if (!t) throw new ApiError(404, "not_found");
  const { token, expiresAt } = await svc.intake.createLink(ctx, section_id);
  return json({ url: `${SITE_URL}/s/${t.slug}/student-form/${token}`, expires_at: expiresAt }, 201);
});

export const GET = tenantRoute("student_intake:verify", "core.sis", async ({ url, ctx, svc }) => json({ items: await svc.intake.listLinks(ctx, sectionParam(url)) }));

/** Stops every open link of a section (families who have not filled it in will need a new link). */
export const DELETE = tenantRoute("student_intake:verify", "core.sis", async ({ url, ctx, svc }) => { await svc.intake.closeLinks(ctx, sectionParam(url)); return json({ ok: true }); });
