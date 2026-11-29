/** Idempotent demo principal + UPI settings for the demo-cbse sandbox. Pure of I/O details: takes a Supabase-shaped client. */
export const DEMO_SLUG = "demo-cbse";
export const DEMO_EMAIL_DEFAULT = "principal@demo-cbse.dronaiq.in";
export const DEMO_UPI = { upi_vpa: "demoschool@upi", payee_name: "Demo CBSE Academy" } as const;

interface Res<T> { data: T | null; error: { message: string } | null }
/** The slice of @supabase/supabase-js this script uses. */
export interface SeedClient {
  auth: { admin: {
    listUsers(p: { page: number; perPage: number }): Promise<Res<{ users: { id: string; email?: string | null }[] }>>;
    createUser(a: { email: string; password: string; email_confirm: boolean }): Promise<Res<{ user: { id: string } | null }>>;
    updateUserById(id: string, a: { password: string; email_confirm: boolean }): Promise<Res<unknown>>;
  } };
  from(table: string): {
    select(cols: string): { eq(c: string, v: string): { eq(c: string, v: string): { maybeSingle(): Promise<Res<Record<string, unknown>>> }; maybeSingle(): Promise<Res<Record<string, unknown>>> } };
    upsert(row: Record<string, unknown>, o: { onConflict: string }): Promise<Res<unknown>>;
    update(row: Record<string, unknown>): { eq(c: string, v: string): { eq(c: string, v: string): Promise<Res<unknown>> } };
  };
}
export interface SeedInput { email: string; password: string }
export interface SeedResult { userId: string; created: boolean; tenantId: string; entitlementEnabled: boolean }

export function validateSeedInput(env: Record<string, string | undefined>): SeedInput {
  const email = (env.DEMO_ADMIN_EMAIL?.trim() || DEMO_EMAIL_DEFAULT).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("DEMO_ADMIN_EMAIL is not a valid email address.");
  const password = env.DEMO_ADMIN_PASSWORD ?? "";
  if (!password) throw new Error("Set DEMO_ADMIN_PASSWORD in .env.local (the script never invents or prints a password).");
  if (password.length < 12) throw new Error("DEMO_ADMIN_PASSWORD must be at least 12 characters.");
  if (password.toLowerCase().includes("password")) throw new Error("DEMO_ADMIN_PASSWORD is too guessable; choose something else.");
  return { email, password };
}

const must = <T>(r: Res<T>, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`);
  return r.data as T;
};

export async function seedDemoAdmin(db: SeedClient, input: SeedInput): Promise<SeedResult> {
  const tenant = must(await db.from("tenants").select("id").eq("slug", DEMO_SLUG).maybeSingle(), "Looking up demo-cbse");
  if (!tenant) throw new Error("Tenant demo-cbse does not exist yet. Run `npm run seed:demo` first.");
  const tenantId = String(tenant.id);

  let userId: string | null = null;
  for (let page = 1; page <= 50 && !userId; page++) {
    const batch = must(await db.auth.admin.listUsers({ page, perPage: 1000 }), "Listing users").users;
    userId = batch.find((u) => u.email?.toLowerCase() === input.email)?.id ?? null;
    if (batch.length < 1000) break;
  }
  let created = false;
  if (userId) {
    must(await db.auth.admin.updateUserById(userId, { password: input.password, email_confirm: true }), "Updating demo principal");
  } else {
    const u = must(await db.auth.admin.createUser({ email: input.email, password: input.password, email_confirm: true }), "Creating demo principal").user;
    if (!u) throw new Error("Creating demo principal: no user returned.");
    userId = u.id; created = true;
  }

  must(await db.from("tenant_memberships").upsert({ tenant_id: tenantId, user_id: userId, role: "principal", status: "active" }, { onConflict: "tenant_id,user_id" }), "Linking membership");

  const ent = must(await db.from("tenant_entitlements").select("config, enabled").eq("tenant_id", tenantId).eq("plugin_key", "fee_recovery").maybeSingle(), "Reading fee_recovery entitlement");
  if (!ent) throw new Error("demo-cbse has no fee_recovery entitlement. Run `npm run seed:demo` first.");
  const config = { ...((ent.config as Record<string, unknown> | null) ?? {}), ...DEMO_UPI };
  must(await db.from("tenant_entitlements").update({ config }).eq("tenant_id", tenantId).eq("plugin_key", "fee_recovery"), "Saving UPI settings");

  return { userId, created, tenantId, entitlementEnabled: ent.enabled === true };
}
