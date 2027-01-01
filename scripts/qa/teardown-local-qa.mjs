#!/usr/bin/env node
/**
 * Reproducible non-production local QA teardown script (Wave 0.1).
 * Removes ONLY synthetic qa-synth-* tenants and @synth.dronaiq.local users from a verified local instance.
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
      throw new Error(`SAFETY BLOCK: Refusing teardown on forbidden host "${host}".`);
    }
  }
  const allow = new Set((process.env.QA_ALLOWED_HOSTS || "").split(",").map((x) => x.trim().toLowerCase()).filter(Boolean));
  if (!LOCAL_HOSTS.has(host) && !allow.has(host)) {
    throw new Error(`SAFETY BLOCK: Host "${host}" is not localhost or in QA_ALLOWED_HOSTS.`);
  }
}

async function main() {
  const url = process.env.QA_LOCAL_SUPABASE_URL;
  const serviceKey = process.env.QA_LOCAL_SERVICE_ROLE_KEY;
  if (!url || !serviceKey) {
    console.error("Set QA_LOCAL_SUPABASE_URL and QA_LOCAL_SERVICE_ROLE_KEY (local non-prod only).");
    process.exit(1);
  }
  assertSafeLocalUrl(url);

  const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });

  const { data: tenants } = await client.from("tenants").select("id, slug").like("slug", "qa-synth-%");
  for (const t of tenants ?? []) {
    await client.from("tenant_memberships").delete().eq("tenant_id", t.id);
    await client.from("tenants").delete().eq("id", t.id);
  }

  const { data: listed } = await client.auth.admin.listUsers();
  let removedUsers = 0;
  for (const u of listed?.users ?? []) {
    if (u.email?.toLowerCase().endsWith("@synth.dronaiq.local")) {
      await client.auth.admin.deleteUser(u.id);
      removedUsers++;
    }
  }

  console.log(`Teardown complete on ${url}: removed ${(tenants ?? []).length} synthetic tenants and ${removedUsers} synthetic users.`);
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
