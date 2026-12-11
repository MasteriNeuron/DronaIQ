import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { portalWho, readBody } from "@/lib/aira/http";
import { handover } from "@/lib/aira/server";

/** Signed-in portal users (parents, students, staff): the school comes from their verified membership. */
export const POST = tenantRoute("chatbot:ask", "aira_assistant", async ({ req, ctx }) => json(await handover(await portalWho(ctx), await readBody(req), { admissionsCrm: false }), 201));
