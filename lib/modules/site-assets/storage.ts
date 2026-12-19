import type { getMediaProvider } from "@/lib/storage/mediaProvider";
import type { StoragePort } from "./ports";

/** The S3-compatible provider already used for school media (Backblaze B2 or R2), seen through the narrow port this module needs. */
export function createS3StoragePort(p: ReturnType<typeof getMediaProvider>): StoragePort {
  return {
    async presignPrivateUpload({ tenantId, mime, size }) { const s = await p.presignUpload({ tenantId, visibility: "private", contentType: mime, size }); return { key: s.key, url: s.url, method: s.method, headers: s.headers }; },
    head: ({ tenantId, key }) => p.headObject({ tenantId, key }),
    read: ({ tenantId, key, maxBytes }) => p.readObject({ tenantId, key, maxBytes }),
    copyToPublic: ({ tenantId, privateKey, publicKey, mime }) => p.copyToPublic({ tenantId, privateKey, publicKey, contentType: mime }),
    remove: ({ tenantId, key }) => p.deleteObject({ tenantId, key }),
    moveToPrivate: ({ tenantId, publicKey }) => p.moveToPrivate({ tenantId, publicKey }),
    restoreToPublic: ({ tenantId, publicKey }) => p.restoreToPublic({ tenantId, publicKey }),
    publicObjectExists: ({ tenantId, publicKey }) => p.publicObjectExists({ tenantId, publicKey }),
    presignRead: ({ tenantId, key, seconds }) => p.presignRead({ tenantId, key, expiresIn: seconds }),
  };
}
