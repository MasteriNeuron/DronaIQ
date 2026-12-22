import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { z } from "zod";

const body = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
export const POST = tenantRoute<{ id: string }>("notifications:read", "core.messaging", async ({ req, ctx, params }) => json(await platform().verifyContact(ctxOf(ctx), params.id, body.parse(await readJson(req)).code)));
