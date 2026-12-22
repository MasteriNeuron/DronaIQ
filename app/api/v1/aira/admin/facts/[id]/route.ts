import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import * as A from "@/lib/aira/admin";

const P = "chatbot:admin", PLUGIN = "aira_assistant";

type Id = { id: string };
export const PATCH = tenantRoute<Id>(P, PLUGIN, async ({ req, ctx, params }) => json(await A.updateFact(createAdminClient(), ctx, params.id, await readJson(req))));
export const DELETE = tenantRoute<Id>(P, PLUGIN, async ({ ctx, params }) => { await A.deleteFact(createAdminClient(), ctx, params.id); return json({ ok: true }); });
