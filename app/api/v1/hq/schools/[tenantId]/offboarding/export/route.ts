import { z } from "zod";
import { errorResponse, ApiError, isSameOriginWrite } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { exportSchool } from "@/lib/offboarding/export";

/** POST, not GET: each download is recorded, so it must not be triggered by a link or a cross-site page. */
export async function POST(req: Request, next: { params: Promise<{ tenantId: string }> }): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:schools.suspend");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const tenantId = z.uuid().parse((await next.params).tenantId);
    const db = createAdminClient();
    const lines = exportSchool((fn, args) => call(db, fn, args), actor.id, tenantId);
    // The first line is read before answering, so that a refusal is an HTTP error and not a broken download.
    let pending: IteratorResult<string> | null = await lines.next();
    const encoder = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        const step = pending ?? (await lines.next());
        pending = null;
        if (step.done) controller.close();
        else controller.enqueue(encoder.encode(step.value));
      },
      async cancel() { await lines.return(undefined); },
    });
    return new Response(body, {
      headers: {
        "content-type": "application/x-ndjson; charset=utf-8",
        "content-disposition": `attachment; filename="school-export-${tenantId}.ndjson"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) { return errorResponse(e); }
}
