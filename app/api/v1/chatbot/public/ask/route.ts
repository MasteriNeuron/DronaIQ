import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json, readJson } from "@/lib/api/errors";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { createChatbotService } from "@/lib/modules/chatbot/service";

const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });

export async function POST(req: Request): Promise<Response> {
  try {
    const ip = getClientIp(req.headers);
    if (!limiter.check(ip).allowed) {
      throw new ApiError(429, "rate_limited");
    }
    const svc = createChatbotService(createAdminClient());
    const result = await svc.askPublic(await readJson(req));
    return json(result);
  } catch (e) {
    return errorResponse(e);
  }
}
