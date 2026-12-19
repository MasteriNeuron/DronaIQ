import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { EntitlementRecord, TenantRecord, TenantStore } from "./types";

const TENANT_COLS =
  "id, slug, custom_domain, custom_domain_verified_at, institution_type, board, name, city, state, student_band, status, theme_id, brand_config, plan";

type TenantRow = {
  id: string; slug: string; custom_domain: string | null; custom_domain_verified_at: string | null; institution_type: TenantRecord["institutionType"];
  board: TenantRecord["board"]; name: string; city: string | null; state: string | null;
  student_band: string | null; status: TenantRecord["status"]; theme_id: TenantRecord["themeId"];
  brand_config: Record<string, unknown> | null;
  plan: string | null;
};

function mapTenant(r: TenantRow): TenantRecord {
  return {
    id: r.id, slug: r.slug, customDomain: r.custom_domain, customDomainVerified: r.custom_domain_verified_at != null, institutionType: r.institution_type,
    board: r.board, name: r.name, city: r.city, state: r.state, studentBand: r.student_band,
    status: r.status, themeId: r.theme_id, brandConfig: r.brand_config ?? {}, plan: r.plan ?? null,
  };
}

async function one(column: "slug" | "custom_domain" | "id", value: string): Promise<TenantRecord | null> {
  let q = createAdminClient().from("tenants").select(TENANT_COLS).eq(column, value);
  // A custom domain routes traffic only after its ownership has been verified.
  if (column === "custom_domain") q = q.not("custom_domain_verified_at", "is", null);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(`tenant lookup failed: ${error.message}`);
  return data ? mapTenant(data as TenantRow) : null;
}

export const supabaseTenantStore: TenantStore = {
  findTenantBySlug: (slug) => one("slug", slug),
  findTenantByCustomDomain: (d) => one("custom_domain", d),
  findTenantById: (id) => one("id", id),
  async listEntitlements(tenantId) {
    const { data, error } = await createAdminClient()
      .from("tenant_entitlements")
      .select("plugin_key, enabled, plan_tier, config, valid_until")
      .eq("tenant_id", tenantId);
    if (error) throw new Error(`entitlement lookup failed: ${error.message}`);
    return (data ?? []).map((e): EntitlementRecord => ({
      pluginKey: e.plugin_key, enabled: e.enabled, planTier: e.plan_tier,
      config: (e.config as Record<string, unknown>) ?? {}, validUntil: e.valid_until,
    }));
  },
};
