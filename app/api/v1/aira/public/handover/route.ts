import { errorResponse, json } from "@/lib/api/errors";
import { publicWho, readBody, withCookie } from "@/lib/aira/http";
import { handover } from "@/lib/aira/server";

/** "Talk to the school": a callback, visit or enquiry request, only with the visitor's consent. */
export async function POST(req: Request): Promise<Response> {
  try {
    const body = (await readBody(req)) as { tenant_slug?: unknown };
    const { who, setCookie, admissionsCrm } = await publicWho(req, body?.tenant_slug);
    return withCookie(json(await handover(who, body, { admissionsCrm }), 201), setCookie);
  } catch (e) {
    return errorResponse(e);
  }
}
