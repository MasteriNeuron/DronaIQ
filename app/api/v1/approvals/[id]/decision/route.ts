import { z } from "zod";
import { principalFor, tenantRoute } from "@/lib/api/v1";
import { ApiError, json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createWorkflowService } from "@/lib/modules/workflows/service";

const Body = z.object({ decision: z.enum(["approved", "rejected"]), note: z.string().max(1000).default("") });

/** Decide a request. Never the requester or the person it is about (checked here and again by the database). */
export const POST = tenantRoute<{ id: string }>("workflows:request", "core.rbac", async ({ req, ctx, params }) => {
  if (!z.uuid().safeParse(params.id).success) throw new ApiError(400, "invalid_request");
  const b = Body.safeParse(await req.json().catch(() => null));
  if (!b.success) throw new ApiError(400, "invalid_request");
  const p = await principalFor(ctx);
  return json({ item: await createWorkflowService(createAdminClient()).decide(p, params.id, b.data.decision, b.data.note) });
});
