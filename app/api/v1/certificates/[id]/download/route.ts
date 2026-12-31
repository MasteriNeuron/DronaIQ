import { createAdminClient } from "@/lib/supabase/admin";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { hashIp } from "@/lib/audit/log";
import { getClientIp } from "@/lib/security/rateLimiter";
import { createMediaProvider, mediaConfigFromEnv } from "@/lib/storage/mediaProvider";
import { createCertificateLifecycleService } from "@/lib/modules/certificates/lifecycle-service";
import { assertPrivateTenantStorageKey, clampSignedUrlTtl, type CertificateVaultAdapter } from "@/lib/modules/certificates/vault-adapter";

function resolveS3Vault(): CertificateVaultAdapter | undefined {
  try {
    const media = createMediaProvider(mediaConfigFromEnv());
    return {
      providerName: "s3_private",
      createPrivateKey: (tenantId, mimeType) => media.keyFor(tenantId, "private", mimeType),
      assertPrivateTenantKey: assertPrivateTenantStorageKey,
      async presignDownload(tenantId, storageKey, ttlSeconds) {
        const expiresInSeconds = clampSignedUrlTtl(ttlSeconds);
        const url = await media.presignRead({ tenantId, key: storageKey, expiresIn: expiresInSeconds });
        return { url, expiresInSeconds };
      },
    };
  } catch {
    return undefined;
  }
}

export const GET = tenantRoute<{ id: string }>(
  ["certificates:manage", "certificates:request"],
  "core.certificates",
  async ({ req, url, ctx, params }) => {
    const svc = createCertificateLifecycleService(createAdminClient(), { vaultAdapter: resolveS3Vault() });
    const ip = getClientIp(req.headers);
    const secret = process.env.AUDIT_IP_HASH_SECRET;
    const ttlParam = Number(url.searchParams.get("ttl_seconds") ?? 600);
    return json(
      await svc.getDownloadUrl(
        { tenantId: ctx.tenantId, userId: ctx.userId, role: ctx.role },
        params.id,
        {
          ttlSeconds: Number.isFinite(ttlParam) ? ttlParam : 600,
          ipHash: secret ? hashIp(ip, secret) : null,
          userAgent: req.headers.get("user-agent"),
        },
      ),
    );
  },
);
