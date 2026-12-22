import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { tenantById } from "@/lib/tenant/memo";
import { schoolPack } from "@/lib/aira/server";
import { answer } from "@/lib/aira/engine";
import { z } from "zod";

const body = z.object({ question: z.string().trim().min(1).max(1000), viewer: z.enum(["public", "parent", "student", "staff"]).default("public") });
/** "Try it" for staff: answers as a chosen audience would see it. Nothing is stored or counted. */
export const POST = tenantRoute("chatbot:admin", "aira_assistant", async ({ req, ctx }) => {
  const p = body.parse(await readJson(req));
  const tenant = await tenantById(ctx.tenantId);
  const entry = await schoolPack(ctx.tenantId, tenant?.name ?? "School", createAdminClient());
  return json(answer(entry.pack, entry.index, p.question, p.viewer));
});
