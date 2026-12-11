import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import * as A from "@/lib/aira/admin";

const P = "chatbot:admin", PLUGIN = "aira_assistant";

export const GET = tenantRoute(P, PLUGIN, async ({ url, ctx }) => json(await A.analytics(createAdminClient(), ctx, Math.min(90, Math.max(1, Number(url.searchParams.get("days") ?? 30) || 30)))));
