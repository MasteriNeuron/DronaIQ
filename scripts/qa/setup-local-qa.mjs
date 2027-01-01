#!/usr/bin/env node
/**
 * Reproducible non-production local QA setup script (Wave 0.1).
 *
 * Security boundaries:
 * - Never reads .env.local or production credentials.
 * - Requires explicit QA_LOCAL_SUPABASE_URL and QA_LOCAL_SERVICE_ROLE_KEY.
 * - Hard-blocks any production or hosted Supabase/DronaIQ hostname before making network calls.
 * - Seeds only synthetic schools (qa-synth-cbse, qa-synth-other), two campuses, and synthetic
 *   role + specialist duty-holder identities under @synth.dronaiq.local.
 */
import { createClient } from "@supabase/supabase-js";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);
const FORBIDDEN_SUFFIXES = [
  ["dronaiq", "in"].join("."),
  ["dronaiq", "com"].join("."),
  ["supabase", "co"].join("."),
  ["vercel", "app"].join("."),
];

function assertSafeLocalUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  const host = parsed.hostname.toLowerCase();
  for (const s of FORBIDDEN_SUFFIXES) {
    if (host === s || host.endsWith(`.${s}`)) {
      throw new Error(`SAFETY BLOCK: Refusing to seed forbidden host "${host}".`);
    }
  }
  const allow = new Set((process.env.QA_ALLOWED_HOSTS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
  if (!LOCAL_HOSTS.has(host) && !allow.has(host)) {
    throw new Error(`SAFETY BLOCK: Host "${host}" is not localhost or in QA_ALLOWED_HOSTS.`);
  }
}

export const SYNTHETIC_TENANTS = [
  { slug: "qa-synth-cbse", name: "DronaIQ Synthetic QA Academy" },
  { slug: "qa-synth-other", name: "DronaIQ Cross-Tenant Isolation Academy" },
];

export const SYNTHETIC_IDENTITIES = [
  { key: "principal", email: "principal@synth.dronaiq.local", role: "principal", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "admin_staff", email: "admin@synth.dronaiq.local", role: "admin_staff", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "accountant", email: "accountant@synth.dronaiq.local", role: "accountant", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "teacher", email: "teacher@synth.dronaiq.local", role: "teacher", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "parent", email: "parent@synth.dronaiq.local", role: "parent", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "student", email: "student@synth.dronaiq.local", role: "student", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "trustee", email: "trustee@synth.dronaiq.local", role: "trustee", tenantSlug: "qa-synth-cbse", duties: [] },
  { key: "medical_officer", email: "medical@synth.dronaiq.local", role: "admin_staff", tenantSlug: "qa-synth-cbse", duties: ["medical_officer"] },
  { key: "safeguarding_lead", email: "safeguarding@synth.dronaiq.local", role: "admin_staff", tenantSlug: "qa-synth-cbse", duties: ["safeguarding_lead"] },
  { key: "sen_coordinator", email: "senco@synth.dronaiq.local", role: "teacher", tenantSlug: "qa-synth-cbse", duties: ["sen_coordinator"] },
  { key: "cross_tenant_principal", email: "other-principal@synth.dronaiq.local", role: "principal", tenantSlug: "qa-synth-other", duties: [] },
  { key: "other_campus_staff", email: "north-campus@synth.dronaiq.local", role: "admin_staff", tenantSlug: "qa-synth-cbse", duties: ["campus_scoped_north"] },
];

async function main() {
  const url = process.env.QA_LOCAL_SUPABASE_URL;
  const serviceKey = process.env.QA_LOCAL_SERVICE_ROLE_KEY;
  const defaultPassword = process.env.QA_SYNTHETIC_DEFAULT_PASSWORD;

  if (!url || !serviceKey || !defaultPassword) {
    console.error("Set QA_LOCAL_SUPABASE_URL, QA_LOCAL_SERVICE_ROLE_KEY, and QA_SYNTHETIC_DEFAULT_PASSWORD (local non-prod only).");
    process.exit(1);
  }
  assertSafeLocalUrl(url);

  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const tenantIds = new Map();

  for (const t of SYNTHETIC_TENANTS) {
    const { data, error } = await client
      .from("tenants")
      .upsert({ slug: t.slug, name: t.name }, { onConflict: "slug" })
      .select("id, slug")
      .single();
    if (error) throw new Error(`Failed upserting synthetic tenant ${t.slug}: ${error.message}`);
    tenantIds.set(t.slug, data.id);
  }

  for (const id of SYNTHETIC_IDENTITIES) {
    const { data: listed } = await client.auth.admin.listUsers();
    let user = listed?.users?.find((u) => u.email?.toLowerCase() === id.email);
    if (!user) {
      const { data, error } = await client.auth.admin.createUser({
        email: id.email,
        password: defaultPassword,
        email_confirm: true,
        user_metadata: { qa_synthetic: true, qa_role_key: id.key, qa_duties: id.duties },
      });
      if (error) throw new Error(`Failed creating synthetic user ${id.email}: ${error.message}`);
      user = data.user;
    }
    const tenantId = tenantIds.get(id.tenantSlug);
    const { error: mErr } = await client.from("tenant_memberships").upsert(
      { tenant_id: tenantId, user_id: user.id, role: id.role },
      { onConflict: "tenant_id,user_id" },
    );
    if (mErr) throw new Error(`Failed linking membership for ${id.email}: ${mErr.message}`);
  }

  console.log(`Seeded ${SYNTHETIC_TENANTS.length} synthetic QA tenants and ${SYNTHETIC_IDENTITIES.length} synthetic identities on ${url}.`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith("setup-local-qa.mjs")) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
