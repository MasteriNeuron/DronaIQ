import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));

describe("website media storage not configured", () => {
  it("answers 503 storage_unconfigured instead of a bare 500", async () => {
    for (const k of ["S3_ENDPOINT", "S3_REGION", "S3_BUCKET_NAME", "S3_ACCESS_KEY_ID", "S3_SECRET_ACCESS_KEY"]) vi.stubEnv(k, "");
    const { createRuntimeAssetService } = await import("@/lib/modules/site-assets/runtime");
    try {
      createRuntimeAssetService();
      throw new Error("should have thrown");
    } catch (e) {
      expect((e as { status?: number }).status).toBe(503);
      expect((e as { code?: string }).code).toBe("storage_unconfigured");
    }
    vi.unstubAllEnvs();
  });
});
