import { z } from "zod";
import { ApiError, errorResponse, isSameOriginWrite, json, readJson } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import {
  INDEXNOW_MAX_URLS_PER_BATCH,
  IndexNowConfigurationError,
  IndexNowValidationError,
  submitIndexNow,
} from "@/lib/seo/indexnow";

const limiter = createRateLimiter({ limit: 10, windowMs: 60_000 });

const requestSchema = z
  .object({
    urls: z.array(z.string().trim().min(1).max(500)).min(1).max(INDEXNOW_MAX_URLS_PER_BATCH),
  })
  .strict();

export async function POST(req: Request): Promise<Response> {
  try {
    await requireHqPermissionApi("hq:site.edit");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    if (!limiter.check(getClientIp(req.headers)).allowed) throw new ApiError(429, "rate_limited");

    const parsed = requestSchema.parse(await readJson(req));
    const result = await submitIndexNow(parsed.urls);
    if (!result.accepted) {
      return json(
        {
          ok: false,
          accepted: false,
          status: result.status,
          submitted_count: result.submittedCount,
          attempts: result.attempts,
          message: result.message,
        },
        result.status >= 400 && result.status < 500 ? 400 : 502,
      );
    }
    return json({
      ok: true,
      accepted: true,
      status: result.status,
      submitted_count: result.submittedCount,
      attempts: result.attempts,
      message: result.message,
    });
  } catch (e) {
    if (e instanceof IndexNowValidationError) {
      return json({ error: "validation_error", message: e.message, invalid_urls: e.invalidUrls }, 400);
    }
    if (e instanceof IndexNowConfigurationError) {
      return json({ error: "indexnow_not_configured", message: e.message }, 503);
    }
    return errorResponse(e);
  }
}
