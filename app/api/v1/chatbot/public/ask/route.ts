import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json, readJson } from "@/lib/api/errors";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { createChatbotService } from "@/lib/modules/chatbot/service";
import { assertPluginEnabled } from "@/lib/plugins/registry";
import { supabaseTenantStore } from "@/lib/tenant/store";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

/** The assistant on a school's public website is part of the Parent AI add-on. */
export async function POST(req: Request): Promise<Response> {
  try {
    const ip = getClientIp(req.headers);
    if (!limiter.check(ip).allowed) {
      throw new ApiError(429, "rate_limited");
    }
    const body = await readJson(req);
    const slug = typeof (body as { tenant_slug?: unknown } | null)?.tenant_slug === "string" ? (body as { tenant_slug: string }).tenant_slug : "";
    const tenant = slug ? await supabaseTenantStore.findTenantBySlug(slug) : null;
    if (tenant) await assertPluginEnabled(tenant.id, "parent_ai");
    const svc = createChatbotService(createAdminClient());
    const result = await svc.askPublic(body);
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
