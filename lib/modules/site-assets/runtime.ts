import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { getMediaProvider } from "@/lib/storage/mediaProvider";
import { ApiError } from "@/lib/api/errors";
import { createSiteAssetService } from "./service";
import { createS3StoragePort } from "./storage";
import { pendingScanner, unavailableConsent } from "./ports";

/**
 * The live wiring. Scanning and consent are deliberately the "not available" adapters until Module 30 (scanner) and Module 4
 * (publication consent) provide real ones: files are reported as NOT scanned, and identifiable child media cannot be published.
 */
export const createRuntimeAssetService = () => {
  // Media storage is configured per deployment. When it is not, say so plainly (503) instead of a bare 500.
  let storage: ReturnType<typeof createS3StoragePort>;
  try { storage = createS3StoragePort(getMediaProvider()); }
  catch { throw new ApiError(503, "storage_unconfigured", "Website media storage is not configured for this deployment."); }
  return createSiteAssetService({ db: createAdminClient() as unknown as Rpc, storage, scanner: pendingScanner, consent: unavailableConsent });
};
