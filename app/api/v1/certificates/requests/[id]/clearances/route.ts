import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";

const requestClearancesBody = z.object({
  action: z.literal("request"),
  departments: z.array(z.enum(["fees", "library", "transport", "hostel", "other"])).min(1).max(10).optional(),
}).strict();

export const POST = tenantRoute<{ id: string }>(
  ["certificates:manage", "certificates:clear_fees", "certificates:approve"],
  "core.certificates",
  async ({ req, ctx, params }) => {
    const body = (await readJson(req)) as Record<string, unknown>;
    const svc = createCertificateLifecycleService(createAdminClient());
    const actor = { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role };
    if (body && body.action === "request") {
      const parsed = requestClearancesBody.parse(body);
      return json(await svc.requestClearances(actor, params.id, parsed.departments));
    }
    return json(await svc.decideClearance(actor, params.id, body));
  },
);
