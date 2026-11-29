import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { aiService } from "@/lib/modules/ai-orchestrator/server";

/** Helpful / not helpful on an answer the caller was given. Public-site answers are anonymous and cannot be rated. */
export const POST = tenantRoute("chatbot:ask", "core.chatbot", async ({ req, ctx }) => json(await aiService().feedback({ tenantId: ctx.tenantId, userId: ctx.userId }, await readJson(req))));
