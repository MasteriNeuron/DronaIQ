import { errorResponse, json } from "@/lib/api/errors";
import { publicWho, readBody, withCookie } from "@/lib/aira/http";
import { ask } from "@/lib/aira/server";

/** A question from a school website visitor. The school comes from the site's slug, never from anything else. */
export async function POST(req: Request): Promise<Response> {
  try {
    const body = (await readBody(req)) as { tenant_slug?: unknown };
    const { who, setCookie } = await publicWho(req, body?.tenant_slug);
    return withCookie(json(await ask(who, body)), setCookie);
  } catch (e) {
    return errorResponse(e);
  }
}
