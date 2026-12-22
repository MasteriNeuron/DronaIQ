import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashIp } from "@/lib/audit/log";
import { getClientIp } from "@/lib/security/rateLimiter";
import { ApiError } from "@/lib/api/errors";
import { getMediaProvider } from "@/lib/storage/mediaProvider";
import { createDocumentsService } from "./service";
import { createS3DocumentStorage, type DocumentStorage } from "./storage";

let override: DocumentStorage | null = null;
/** Tests only: lets a route test run against in-memory storage. */
export function setDocumentStorageForTests(s: DocumentStorage | null) { override = s; }

function storage(): DocumentStorage {
  if (override) return override;
  try { return createS3DocumentStorage(getMediaProvider()); }
  catch { throw new ApiError(503, "storage_unconfigured", "Private document storage is not configured for this deployment."); }
}

export const documentsService = () => createDocumentsService(createAdminClient(), storage());

/** IP and browser are stored for the access log only as a salted hash and a short browser string. */
export function auditOf(req: Request) {
  const secret = process.env.AUDIT_IP_HASH_SECRET;
  return { ipHash: secret ? hashIp(getClientIp(req.headers), secret) : null, userAgent: req.headers.get("user-agent") };
}

/** After issuing: makes the certificate's file appear in the vault. Never throws; the certificate is already issued either way and the sync route repeats it. */
export async function registerCertificateQuietly(ctx: { tenantId: string; userId: string }, certificateId: string): Promise<void> {
  try { await documentsService().registerCertificate(ctx, certificateId); } catch { /* retried by POST /api/v1/documents/sync-certificate */ }
}
