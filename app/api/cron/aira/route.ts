import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { cronAuthorized } from "@/lib/security/cron";
import { createAdminClient } from "@/lib/supabase/admin";
import { mediaConfigFromEnv } from "@/lib/storage/mediaProvider";
import { chatStore, schoolsWithChats } from "@/lib/aira/chat-store";
import { flushStats } from "@/lib/aira/server";

export const dynamic = "force-dynamic";

/**
 * Nightly (after midnight IST): for every school with Aira chats on this server -
 *   1. delete conversations older than the school's retention window,
 *   2. copy the school's chat file, compressed, to private storage (B2):
 *      tenants/<school>/private/aira-chats/<day>.db.gz (one file per school per day; older days can be expired with a
 *      B2 lifecycle rule matching the school's retention).
 * Also sends the last minute of statistics. Schools are processed one at a time so the server stays responsive.
 */
export async function GET(request: Request) {
  if (!cronAuthorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
  const db = createAdminClient();
  const ids = schoolsWithChats();
  const { data } = ids.length ? await db.from("school_assistant_settings").select("tenant_id, retention_days").in("tenant_id", ids) : { data: [] };
  const retention = new Map((data ?? []).map((r) => [r.tenant_id as string, Number(r.retention_days)]));
  let s3: S3Client | null = null, bucket = "";
  try {
    const cfg = mediaConfigFromEnv();
    bucket = cfg.bucket;
    s3 = new S3Client({ endpoint: cfg.endpoint, region: cfg.region, credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey }, forcePathStyle: true, requestChecksumCalculation: "WHEN_REQUIRED", responseChecksumValidation: "WHEN_REQUIRED" });
  } catch { /* storage not configured: purge only */ }
  const out = { schools: ids.length, purgedSessions: 0, backedUp: 0, backupBytes: 0, failed: 0 };
  for (const id of ids) {
    try {
      out.purgedSessions += await chatStore.purge(id, retention.get(id) ?? 180);
      if (!s3) continue;
      const tmp = join(tmpdir(), `aira-${id}-${Date.now()}.db`);
      await chatStore.backupTo(id, tmp);
      const body = gzipSync(await readFile(tmp), { level: 6 });
      await rm(tmp, { force: true });
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `tenants/${id}/private/aira-chats/${day}.db.gz`, Body: body, ContentType: "application/gzip", CacheControl: "private, no-store" }));
      out.backedUp++; out.backupBytes += body.length;
    } catch { out.failed++; }
    await new Promise((r) => setImmediate(r));
  }
  await flushStats(db).catch(() => undefined);
  return Response.json({ day, ...out }, { headers: { "Cache-Control": "no-store" } });
}
