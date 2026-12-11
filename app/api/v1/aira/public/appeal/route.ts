import { errorResponse, json } from "@/lib/api/errors";
import { publicWho, readBody, withCookie } from "@/lib/aira/http";
import { appeal } from "@/lib/aira/server";

export async function POST(req: Request): Promise<Response> {
  try {
    const body = (await readBody(req)) as { tenant_slug?: unknown };
    const { who, setCookie } = await publicWho(req, body?.tenant_slug);
    return withCookie(json(await appeal(who, body)), setCookie);
  } catch (e) {
    return errorResponse(e);
  }
}
