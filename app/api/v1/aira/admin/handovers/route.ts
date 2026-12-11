import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import * as A from "@/lib/aira/admin";

const P = "chatbot:admin", PLUGIN = "aira_assistant";

export const GET = tenantRoute(P, PLUGIN, async ({ ctx }) => json({ items: await A.listHandovers(createAdminClient(), ctx) }));
