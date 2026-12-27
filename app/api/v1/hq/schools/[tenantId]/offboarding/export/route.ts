import { z } from "zod";
import { errorResponse, ApiError, isSameOriginWrite, readJson } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { exportSchool } from "@/lib/offboarding/export";
import { encryptArchive, MIN_PASSPHRASE } from "@/lib/offboarding/archive";
import { getMediaProvider } from "@/lib/storage/mediaProvider";

const input = z.object({ passphrase: z.string().min(MIN_PASSPHRASE).max(200) }).strict();

/**
 * POST, not GET: each download is recorded, so it must not be triggered by a link or a cross-site page. Needs a second
 * person's approval (enforced in the database). The archive is encrypted with the passphrase sent here; it is not kept.
 */
export async function POST(req: Request, next: { params: Promise<{ tenantId: string }> }): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:schools.suspend");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const tenantId = z.uuid().parse((await next.params).tenantId);
    const db = createAdminClient();
    const { passphrase } = input.parse(await readJson(req));
    const media = getMediaProvider();
    const lines = encryptArchive(exportSchool((fn, args) => call(db, fn, args), actor.id, tenantId,
      { list: (t) => media.listTenantObjects(t), read: (t, k) => media.streamObject(t, k) }), passphrase);
    // The first line is read before answering, so that a refusal is an HTTP error and not a broken download.
    // (The encrypted header comes before any database read, so read two pieces.)
    const first = await lines.next();
    let pending: IteratorResult<Buffer> | null = await lines.next();
    let header: Buffer | null = first.done ? null : first.value;
    const body = new ReadableStream<Uint8Array>({
      async pull(controller) {
        if (header) { controller.enqueue(new Uint8Array(header)); header = null; return; }
        const step = pending ?? (await lines.next());
        pending = null;
        if (step.done) controller.close();
        else controller.enqueue(new Uint8Array(step.value));
      },
      async cancel() { await lines.return(undefined); },
    });
    return new Response(body, {
      headers: {
        "content-type": "application/octet-stream",
        "content-disposition": `attachment; filename="school-export-${tenantId}.dqx"`,
        "cache-control": "no-store",
      },
    });
  } catch (e) { return errorResponse(e); }
}
