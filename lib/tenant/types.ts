import type { PluginKey } from "@/lib/plugins/keys";

export type ThemeId = "evergreen-heritage" | "royal-oxford" | "gurukul-terracotta" | "linear-slate" | "scholar-burgundy";
export type TenantStatus = "trial" | "active" | "suspended";

export interface TenantRecord {
  id: string;
  slug: string;
  customDomain: string | null;
  /** True only after ownership of the custom domain was verified. An unverified domain is never used in a public URL. */
  customDomainVerified?: boolean;
  institutionType: "k12_school" | "college";
  board: "CBSE" | "ICSE" | "STATE" | "IB";
  name: string;
  city: string | null;
  state: string | null;
  studentBand: string | null;
  status: TenantStatus;
  themeId: ThemeId;
  brandConfig: Record<string, unknown>;
  /** The school's plan (lib/plans/catalog.ts); null for schools set up before plans. */
  plan?: string | null;
}

export interface EntitlementRecord {
  pluginKey: PluginKey | string;
  enabled: boolean;
  planTier: "trial" | "starter" | "pro" | "enterprise";
  config: Record<string, unknown>;
  /** ISO timestamp or null (no expiry). */
  validUntil: string | null;
}

export interface TenantContext {
  tenant: TenantRecord;
  themeId: ThemeId;
  /** Raw rows; always evaluate with isEntitlementActive() so expiry is checked at use time. */
  entitlements: Record<string, EntitlementRecord>;
}

/** Data access seam, so the resolver and guard are testable without a database. */
export interface TenantStore {
  findTenantBySlug(slug: string): Promise<TenantRecord | null>;
  findTenantByCustomDomain(domain: string): Promise<TenantRecord | null>;
  findTenantById(id: string): Promise<TenantRecord | null>;
  listEntitlements(tenantId: string): Promise<EntitlementRecord[]>;
}
