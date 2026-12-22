import { tenantRoute } from "@/lib/api/v1";
import { ApiError, json, readJson } from "@/lib/api/errors";
import * as A from "@/lib/aira/admin";

const P = "chatbot:admin", PLUGIN = "aira_assistant";
import { createRateLimiter } from "@/lib/security/rateLimiter";

const limiter = createRateLimiter({ limit: 10, windowMs: 3600_000 });
/** Reads the school's existing website (SSRF-guarded) and ranks validated themes against its colours. */
export const POST = tenantRoute(P, PLUGIN, async ({ req, ctx }) => {
  if (!limiter.check(ctx.tenantId).allowed) throw new ApiError(429, "rate_limited");
  const body = (await readJson(req)) as { url?: unknown; style?: unknown };
  if (typeof body?.url !== "string") throw new ApiError(400, "validation_error", "Enter the website address");
  return json(await A.suggestFromWebsite(ctx, body.url, body.style === "playful" ? "playful" : "premium"));
});
