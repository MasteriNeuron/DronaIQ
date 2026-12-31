/* Local QA only: adds a second principal to the demo school so maker-checker steps (approvals by someone other than the creator) can be tested.
 * Usage: npx tsx scripts/qa-second-principal.ts --local
 * Refuses any database that is not on localhost / 127.0.0.1, and any school other than the marked demo. Password is printed once to the console. */
import { randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { readSeedEnv } from "./seed-env";
import { DEMO_SLUG } from "../lib/demo/nalanda";

const EMAIL = "principal2@nalanda-demo.dronaiq.in";

async function main() {
  const { url, serviceKey } = readSeedEnv(process.env);
  const host = new URL(url).hostname;
  if (!["localhost", "127.0.0.1", "::1"].includes(host) || !process.argv.includes("--local")) {
    throw new Error(`Refusing: this script only runs against a local database with --local (found ${host}).`);
  }
  const sb = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: tenant, error: te } = await sb.from("tenants").select("id").eq("slug", DEMO_SLUG).maybeSingle();
  if (te || !tenant) throw new Error(`demo school ${DEMO_SLUG} not found: ${te?.message ?? "no row"}`);
  const password = `Qa-${randomBytes(9).toString("base64url")}9!`;
  const list = await sb.auth.admin.listUsers({ page: 1, perPage: 1000 });
  let id = list.data?.users.find((u) => u.email?.toLowerCase() === EMAIL)?.id;
  if (id) {
    const { error } = await sb.auth.admin.updateUserById(id, { password });
    if (error) throw new Error(`reset password: ${error.message}`);
  } else {
    const { data, error } = await sb.auth.admin.createUser({ email: EMAIL, password, email_confirm: true, user_metadata: { full_name: "QA Second Principal" } });
    if (error || !data.user) throw new Error(`create user: ${error?.message}`);
    id = data.user.id;
  }
  const { error: me } = await sb.from("tenant_memberships").upsert({ tenant_id: tenant.id, user_id: id, role: "principal", status: "active" }, { onConflict: "tenant_id,user_id" });
  if (me) throw new Error(`membership: ${me.message}`);
  writeFileSync(".qa-second-principal.txt", `${EMAIL}\n${password}\n`, { mode: 0o600 });
  console.log(`Second principal ready: ${EMAIL}\nPassword (local only): ${password}`);
}
main().catch((e) => { console.error(e.message); process.exit(1); });
