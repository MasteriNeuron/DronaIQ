import { trustRoute } from "@/lib/api/trust";
import { json, readJson, ApiError } from "@/lib/api/errors";

import { z } from "zod";
type P = { trustId: string; requestId: string };
const Body = z.object({ approve: z.boolean() }).strict();
export const POST = trustRoute<P>(async ({ req, userId, trust, params }) => {
  if (!/^[0-9a-f-]{36}$/.test(params.requestId)) throw new ApiError(400, "invalid_request");
  return json(await trust.decide(userId, params.trustId, params.requestId, Body.parse(await readJson(req)).approve));
});
