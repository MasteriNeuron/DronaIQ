import { createAdminClient } from "@/lib/supabase/admin";
import { createOpsIntelligenceService } from "./service";

/** One service per request on the server-side client; routes pass the validated session's tenant, user and role. */
export const opsService = () => createOpsIntelligenceService(createAdminClient());
