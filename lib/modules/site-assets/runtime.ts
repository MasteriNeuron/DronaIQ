import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { getMediaProvider } from "@/lib/storage/mediaProvider";
import { createSiteAssetService } from "./service";
import { createS3StoragePort } from "./storage";
import { pendingScanner, unavailableConsent } from "./ports";

/**
 * The live wiring. Scanning and consent are deliberately the "not available" adapters until Module 30 (scanner) and Module 4
 * (publication consent) provide real ones: files are reported as NOT scanned, and identifiable child media cannot be published.
 */
export const createRuntimeAssetService = () =>
  createSiteAssetService({ db: createAdminClient() as unknown as Rpc, storage: createS3StoragePort(getMediaProvider()), scanner: pendingScanner, consent: unavailableConsent });
